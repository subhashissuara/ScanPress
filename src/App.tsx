import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { ConversionSidebar } from './components/ConversionSidebar';
import { DocumentQueueRail, QueuedPdfItem } from './components/DocumentQueueRail';
import { PagePreviewStage } from './components/PagePreviewStage';
import { OfflineNotice, PWAInstallButton } from './components/PWAInstallButton';
import { ThemeToggle } from './components/ThemeToggle';
import { useTheme } from './hooks/useTheme';
import {
  BatchExportResult,
  BatchProgress,
  ConversionResult,
  convertPdfToScannedPdf,
  createZipBundle,
  getDefaultZipBaseName,
  loadPdfFromBytes,
  PagePreviewResult,
  renderPagePreview,
  sanitizeFileBaseName,
  triggerPdfDownload,
} from './lib/pdfPipeline';
import { generateSampleInvoicePdf } from './lib/samplePdf';
import {
  convertAnyFileToPdfBytes,
  detectSourceFormat,
  getFormatLabel,
  stripFileExtension,
  SUPPORTED_FILE_ACCEPT,
} from './lib/documentConverters';

function createItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export default function App() {
  const { preference: themePreference, resolvedTheme, setPreference: setThemePreference } =
    useTheme();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlsRef = useRef<{ original?: string; scanned?: string }>({});
  const managedObjectUrlsRef = useRef<Set<string>>(new Set());
  const queueRef = useRef<QueuedPdfItem[]>([]);

  const [queue, setQueue] = useState<QueuedPdfItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zipArchiveName, setZipArchiveName] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [dpi, setDpi] = useState<number>(150);
  const [quality, setQuality] = useState<number>(72);

  const [preview, setPreview] = useState<PagePreviewResult | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(false);
  const [loadingStatus, setLoadingStatus] = useState<string | null>(null);
  const [isRenderingPreview, setIsRenderingPreview] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isConverting, setIsConverting] = useState<boolean>(false);
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const [lastExport, setLastExport] = useState<BatchExportResult | null>(null);
  const [sessionHistory, setSessionHistory] = useState<BatchExportResult[]>([]);
  const [isDraggingGlobal, setIsDraggingGlobal] = useState<boolean>(false);

  const dragDepthRef = useRef(0);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const selectedItem = useMemo(
    () => queue.find((item) => item.id === selectedId) ?? queue[0] ?? null,
    [queue, selectedId]
  );

  const activePdf = selectedItem?.pdf ?? null;

  const totalPages = useMemo(
    () => queue.reduce((sum, item) => sum + item.pdf.pageCount, 0),
    [queue]
  );

  const totalOriginalBytes = useMemo(
    () => queue.reduce((sum, item) => sum + item.pdf.originalBytes, 0),
    [queue]
  );

  const revokePreviewUrls = useCallback(() => {
    if (previewUrlsRef.current.original) {
      URL.revokeObjectURL(previewUrlsRef.current.original);
    }
    if (previewUrlsRef.current.scanned) {
      URL.revokeObjectURL(previewUrlsRef.current.scanned);
    }
    previewUrlsRef.current = {};
  }, []);

  // Clean up all PDF workers and Object URLs on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      revokePreviewUrls();
      for (const url of managedObjectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      managedObjectUrlsRef.current.clear();
      for (const item of queueRef.current) {
        item.pdf.dispose().catch(() => {});
      }
    };
  }, [revokePreviewUrls]);

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      if (isConverting) return;

      const files = Array.from(fileList);
      if (files.length === 0) return;

      const supportedFiles = files.filter((f) => detectSourceFormat(f) !== null);
      const skippedUnsupported = files.length - supportedFiles.length;

      if (supportedFiles.length === 0) {
        setErrorMessage(
          'Unsupported file type. Supported formats: PDF, Word (.doc/.docx), RTF, ODT, PowerPoint (.pptx), Excel/CSV, Images, HTML, Markdown, and Text.'
        );
        return;
      }

      setErrorMessage(null);
      setIsLoadingFile(true);
      setLoadingStatus('Reading files...');

      const loadedItems: QueuedPdfItem[] = [];
      const failedNames: string[] = [];

      for (const file of supportedFiles) {
        const format = detectSourceFormat(file)!;
        try {
          if (format === 'pdf') {
            setLoadingStatus(`Reading ${file.name}...`);
          } else {
            setLoadingStatus(`Converting ${getFormatLabel(format)} (${file.name}) to PDF...`);
          }

          const converted = await convertAnyFileToPdfBytes(file);
          const pdfFileName = `${converted.baseName}.pdf`;
          const pdf = await loadPdfFromBytes(converted.pdfBytes, pdfFileName, {
            sourceFormat: converted.sourceFormat,
            originalBytes: converted.originalBytes,
          });
          loadedItems.push({
            id: createItemId(),
            pdf,
            outputName: converted.baseName,
            status: 'ready',
          });
        } catch {
          failedNames.push(file.name);
        }
      }

      if (loadedItems.length > 0) {
        setQueue((prev) => [...prev, ...loadedItems]);
        setSelectedId((prev) => prev ?? loadedItems[0].id);
        setLastExport(null);
      }

      const notices: string[] = [];
      if (skippedUnsupported > 0) {
        notices.push(
          `Skipped ${skippedUnsupported} unsupported ${skippedUnsupported === 1 ? 'file' : 'files'}.`
        );
      }
      if (failedNames.length > 0) {
        notices.push(
          `Could not open ${failedNames.length === 1 ? failedNames[0] : `${failedNames.length} files`} (encrypted, unsupported layout, or corrupted).`
        );
      }
      if (notices.length > 0) {
        setErrorMessage(notices.join(' '));
      }

      setIsLoadingFile(false);
      setLoadingStatus(null);
    },
    [isConverting]
  );

  const handleLoadSample = useCallback(async () => {
    if (isConverting) return;
    setErrorMessage(null);
    setIsLoadingFile(true);
    try {
      const { bytes, fileName } = await generateSampleInvoicePdf();
      const pdf = await loadPdfFromBytes(bytes, fileName);
      const newItem: QueuedPdfItem = {
        id: createItemId(),
        pdf,
        outputName: stripFileExtension(fileName),
        status: 'ready',
      };
      setQueue((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setCurrentPage(1);
      setLastExport(null);
    } catch {
      setErrorMessage('Could not generate the sample invoice PDF.');
    } finally {
      setIsLoadingFile(false);
    }
  }, [isConverting]);

  const handleSelectItem = useCallback((id: string) => {
    setSelectedId(id);
    setCurrentPage(1);
  }, []);

  const handleRenameItem = useCallback((id: string, newBaseName: string) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const cleanPdfName = `${sanitizeFileBaseName(
          newBaseName,
          stripFileExtension(item.pdf.fileName)
        )}.pdf`;
        return {
          ...item,
          outputName: newBaseName,
          result: item.result ? { ...item.result, fileName: cleanPdfName } : undefined,
        };
      })
    );
    // Keep single-file download-again link synced with renamed filename
    setLastExport((prev) => {
      if (!prev) return null;
      if (prev.kind === 'single' && queueRef.current.length === 1 && queueRef.current[0].id === id) {
        const cleanPdfName = `${sanitizeFileBaseName(
          newBaseName,
          stripFileExtension(queueRef.current[0].pdf.fileName)
        )}.pdf`;
        return { ...prev, fileName: cleanPdfName };
      }
      return prev;
    });
  }, []);

  const handleRenameZip = useCallback((nextName: string) => {
    setZipArchiveName(nextName);
  }, []);

  const handleRemoveItem = useCallback(
    (id: string) => {
      if (isConverting) return;

      setQueue((prev) => {
        const target = prev.find((item) => item.id === id);
        if (target) {
          target.pdf.dispose().catch(() => {});
        }
        const next = prev.filter((item) => item.id !== id);
        if (selectedId === id) {
          setSelectedId(next[0]?.id ?? null);
          setCurrentPage(1);
        }
        if (next.length === 0) {
          revokePreviewUrls();
          setPreview(null);
          setZipArchiveName('');
        }
        return next;
      });
      setLastExport(null);
      setErrorMessage(null);
    },
    [isConverting, selectedId, revokePreviewUrls]
  );

  const handleClearAll = useCallback(() => {
    if (isConverting) return;
    setQueue((prev) => {
      for (const item of prev) {
        item.pdf.dispose().catch(() => {});
      }
      return [];
    });
    setSelectedId(null);
    setZipArchiveName('');
    setCurrentPage(1);
    revokePreviewUrls();
    setPreview(null);
    setLastExport(null);
    setErrorMessage(null);
  }, [isConverting, revokePreviewUrls]);

  const triggerFilePicker = useCallback(() => {
    if (isConverting) return;
    fileInputRef.current?.click();
  }, [isConverting]);

  // Debounced live preview rendering whenever active PDF, page, DPI, or quality changes
  useEffect(() => {
    if (!activePdf) {
      revokePreviewUrls();
      setPreview(null);
      return;
    }

    const clampedPage = Math.max(1, Math.min(activePdf.pageCount, currentPage));
    if (clampedPage !== currentPage) {
      setCurrentPage(clampedPage);
      return;
    }

    let cancelled = false;
    setIsRenderingPreview(true);

    const timer = window.setTimeout(async () => {
      try {
        const result = await renderPagePreview(activePdf, clampedPage, dpi, quality);
        if (cancelled) {
          URL.revokeObjectURL(result.originalUrl);
          URL.revokeObjectURL(result.scannedUrl);
          return;
        }
        revokePreviewUrls();
        previewUrlsRef.current = {
          original: result.originalUrl,
          scanned: result.scannedUrl,
        };
        setPreview(result);
      } catch {
        if (!cancelled) {
          setErrorMessage('Failed to render preview for this page.');
        }
      } finally {
        if (!cancelled) {
          setIsRenderingPreview(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePdf, currentPage, dpi, quality, revokePreviewUrls]);

  // Clear completion banner if DPI/Quality changes after an export
  useEffect(() => {
    if (lastExport && (lastExport.dpi !== dpi || lastExport.quality !== quality)) {
      setLastExport(null);
    }
  }, [dpi, quality, lastExport]);

  const handleConvert = useCallback(async () => {
    if (queue.length === 0 || isConverting) return;

    const itemsSnapshot = [...queue];
    const grandTotalPages = itemsSnapshot.reduce((sum, item) => sum + item.pdf.pageCount, 0);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsConverting(true);
    setErrorMessage(null);
    setLastExport(null);

    // Reset queue statuses to ready before starting batch
    setQueue((prev) =>
      prev.map((item) => ({
        ...item,
        status: 'ready',
        pageProgress: undefined,
        error: undefined,
      }))
    );

    const completedResults: ConversionResult[] = [];
    let pagesCompletedSoFar = 0;
    let failedCount = 0;

    try {
      for (let i = 0; i < itemsSnapshot.length; i++) {
        if (controller.signal.aborted) {
          throw new DOMException('Conversion cancelled by user.', 'AbortError');
        }

        const item = itemsSnapshot[i];

        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'converting',
                  pageProgress: { current: 1, total: item.pdf.pageCount },
                }
              : q
          )
        );

        try {
          const result = await convertPdfToScannedPdf(
            item.pdf,
            dpi,
            quality,
            (fileProgress) => {
              const effectivePageFraction =
                (pagesCompletedSoFar +
                  (fileProgress.percent / 100) * item.pdf.pageCount) /
                Math.max(1, grandTotalPages);
              const overallPercent = Math.min(
                itemsSnapshot.length > 1 ? 95 : 99,
                Math.round(effectivePageFraction * (itemsSnapshot.length > 1 ? 95 : 100))
              );

              setProgress({
                fileIndex: i + 1,
                totalFiles: itemsSnapshot.length,
                fileName: item.pdf.fileName,
                phase: fileProgress.phase,
                currentPage: fileProgress.currentPage,
                totalPages: fileProgress.totalPages,
                overallPercent,
              });

              setQueue((prev) =>
                prev.map((q) =>
                  q.id === item.id
                    ? {
                        ...q,
                        pageProgress: {
                          current: fileProgress.currentPage,
                          total: fileProgress.totalPages,
                        },
                      }
                    : q
                )
              );
            },
            controller.signal,
            item.outputName
          );

          managedObjectUrlsRef.current.add(result.url);
          completedResults.push(result);
          pagesCompletedSoFar += item.pdf.pageCount;

          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: 'done', pageProgress: undefined, result }
                : q
            )
          );
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            throw err;
          }
          failedCount += 1;
          pagesCompletedSoFar += item.pdf.pageCount;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'error',
                    pageProgress: undefined,
                    error: 'Failed to rasterize PDF',
                  }
                : q
            )
          );
        }
      }

      if (controller.signal.aborted) {
        throw new DOMException('Conversion cancelled by user.', 'AbortError');
      }

      if (completedResults.length === 0) {
        setErrorMessage('Conversion failed. Try lowering DPI if the files are very large.');
        return;
      }

      if (completedResults.length === 1 && itemsSnapshot.length === 1) {
        const single = completedResults[0];
        const exportRecord: BatchExportResult = {
          kind: 'single',
          url: single.url,
          fileName: single.fileName,
          totalOutputBytes: single.outputBytes,
          totalOriginalBytes: single.originalBytes,
          fileCount: 1,
          totalPages: single.pageCount,
          dpi: single.dpi,
          quality: single.quality,
          completedAt: single.completedAt,
        };
        setLastExport(exportRecord);
        setSessionHistory((prev) => [exportRecord, ...prev].slice(0, 6));
        triggerPdfDownload(exportRecord.url, exportRecord.fileName);
      } else {
        setProgress({
          fileIndex: itemsSnapshot.length,
          totalFiles: itemsSnapshot.length,
          fileName: 'Archive',
          phase: 'zipping',
          currentPage: grandTotalPages,
          totalPages: grandTotalPages,
          overallPercent: 98,
        });

        const resolvedZipBase = zipArchiveName.trim() || getDefaultZipBaseName(completedResults.length);
        const zipRecord = await createZipBundle(completedResults, dpi, quality, resolvedZipBase);
        managedObjectUrlsRef.current.add(zipRecord.url);
        setLastExport(zipRecord);
        setSessionHistory((prev) => [zipRecord, ...prev].slice(0, 6));
        triggerPdfDownload(zipRecord.url, zipRecord.fileName);
      }

      if (failedCount > 0) {
        setErrorMessage(
          `Converted ${completedResults.length} of ${itemsSnapshot.length} files (${failedCount} failed).`
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // Restore any in-progress item to ready state on cancel
        setQueue((prev) =>
          prev.map((q) =>
            q.status === 'converting' ? { ...q, status: 'ready', pageProgress: undefined } : q
          )
        );
      } else {
        setErrorMessage('Conversion failed. Try a slightly lower DPI if the PDFs are very large.');
      }
    } finally {
      abortControllerRef.current = null;
      setIsConverting(false);
      setProgress(null);
    }
  }, [queue, isConverting, dpi, quality, zipArchiveName]);

  const handleCancelConvert = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const metaOrCtrl = e.metaKey || e.ctrlKey;
      if (metaOrCtrl && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        triggerFilePicker();
        return;
      }
      if (metaOrCtrl && e.key === 'Enter' && queue.length > 0 && !isConverting) {
        e.preventDefault();
        handleConvert();
        return;
      }
      if (activePdf && !isConverting && document.activeElement?.tagName !== 'INPUT') {
        if (e.key === 'ArrowLeft' && currentPage > 1) {
          setCurrentPage((p) => Math.max(1, p - 1));
        } else if (e.key === 'ArrowRight' && currentPage < activePdf.pageCount) {
          setCurrentPage((p) => Math.min(activePdf.pageCount, p + 1));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerFilePicker, handleConvert, queue.length, activePdf, isConverting, currentPage]);

  // Window-wide drag and drop support (supports dropping multiple PDFs at once)
  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDraggingGlobal(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingGlobal(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingGlobal(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="min-h-screen lg:h-screen flex flex-col bg-[#F5F7FA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-hidden"
    >
      {/* Hidden multi-file picker supporting PDF, Word (.doc/.docx), RTF, ODT, PPTX, Excel/CSV, Images, HTML, Markdown & Text */}
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_FILE_ACCEPT}
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleAddFiles(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Desktop Top Bar */}
      <header className="h-14 px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sm:gap-6 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="text-blue-700 dark:text-blue-400 shrink-0"
            >
              <rect
                x="4"
                y="3"
                width="16"
                height="18"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.9"
              />
              <line
                x1="2.5"
                y1="12"
                x2="21.5"
                y2="12"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
              <line
                x1="8"
                y1="7.5"
                x2="16"
                y2="7.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                opacity="0.55"
              />
              <line
                x1="8"
                y1="16.5"
                x2="13.5"
                y2="16.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                opacity="0.55"
              />
            </svg>
            <span className="text-[16px] font-bold tracking-tight text-slate-900 dark:text-slate-50">
              ScanPress
            </span>
          </div>

          {selectedItem && (
            <>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 select-none">
                /
              </span>
              <span
                title={`${sanitizeFileBaseName(selectedItem.outputName, stripFileExtension(selectedItem.pdf.fileName))}.pdf`}
                className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate max-w-[140px] sm:max-w-[300px] md:max-w-[420px]"
              >
                {sanitizeFileBaseName(
                  selectedItem.outputName,
                  stripFileExtension(selectedItem.pdf.fileName)
                )}
                .pdf
              </span>
              {queue.length > 1 && (
                <span className="hidden sm:inline text-xs text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                  +{queue.length - 1} more
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {queue.length > 0 && (
            <button
              type="button"
              disabled={isConverting}
              onClick={handleClearAll}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear All
            </button>
          )}

          <ThemeToggle
            preference={themePreference}
            resolvedTheme={resolvedTheme}
            onChange={setThemePreference}
          />

          <PWAInstallButton />

          <button
            type="button"
            disabled={isConverting || isLoadingFile}
            onClick={triggerFilePicker}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-medium hover:bg-slate-800 dark:hover:bg-white active:scale-[0.99] transition-all duration-150 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {queue.length > 0 ? 'Add Files' : 'Open Files'}
          </button>
        </div>
      </header>

      {/* Main Desktop Workbench */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0">
        {queue.length > 0 && (
          <DocumentQueueRail
            items={queue}
            selectedId={selectedItem?.id ?? null}
            currentDpi={dpi}
            currentQuality={quality}
            isConverting={isConverting}
            onSelect={handleSelectItem}
            onAddFiles={triggerFilePicker}
            onRenameItem={handleRenameItem}
            onRemoveItem={handleRemoveItem}
            onClearAll={handleClearAll}
          />
        )}

        <PagePreviewStage
          loadedPdf={activePdf}
          preview={preview}
          isLoadingFile={isLoadingFile}
          loadingStatus={loadingStatus}
          isRenderingPreview={isRenderingPreview}
          errorMessage={errorMessage}
          currentPage={currentPage}
          onPageChange={(next) => {
            if (!activePdf) return;
            setCurrentPage(Math.max(1, Math.min(activePdf.pageCount, next)));
          }}
          onPickFile={triggerFilePicker}
          onLoadSample={handleLoadSample}
          isDraggingGlobal={isDraggingGlobal}
        />

        <ConversionSidebar
          fileCount={queue.length}
          totalPages={totalPages}
          totalOriginalBytes={totalOriginalBytes}
          selectedOutputName={selectedItem ? selectedItem.outputName : null}
          onSelectedOutputNameChange={(nextName) => {
            if (selectedItem) {
              handleRenameItem(selectedItem.id, nextName);
            }
          }}
          zipArchiveName={zipArchiveName}
          onZipArchiveNameChange={handleRenameZip}
          preview={preview}
          dpi={dpi}
          quality={quality}
          onDpiChange={setDpi}
          onQualityChange={setQuality}
          isConverting={isConverting}
          progress={progress}
          lastExport={lastExport}
          sessionHistory={sessionHistory}
          onConvert={handleConvert}
          onCancelConvert={handleCancelConvert}
          onClearAll={handleClearAll}
        />
      </main>

      {/* Quiet Footer */}
      <footer className="px-5 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
        © {new Date().getFullYear()} Subhashis Suara
      </footer>

      {/* Full-window drag overlay when documents are already queued */}
      {isDraggingGlobal && queue.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/25 dark:bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="rounded-xl bg-white dark:bg-slate-900 border-2 border-dashed border-blue-600 dark:border-blue-400 px-10 py-8 shadow-xl text-center">
            <p className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Drop files to add to queue
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              PDF, Word (.doc/.docx), RTF, ODT, PowerPoint (.pptx), Excel/CSV, Images, HTML, Markdown &amp; Text
            </p>
          </div>
        </div>
      )}
      {/* Offline notification when running without network */}
      <OfflineNotice />
    </div>
  );
}
