import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FileUp,
  Loader2,
  MoveHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getFormatLabel } from '../lib/documentConverters';
import { formatBytes, LoadedPdf, PagePreviewResult } from '../lib/pdfPipeline';

export type PreviewMode = 'scanned' | 'compare' | 'original';

interface PagePreviewStageProps {
  loadedPdf: LoadedPdf | null;
  preview: PagePreviewResult | null;
  isLoadingFile: boolean;
  loadingStatus?: string | null;
  isRenderingPreview: boolean;
  errorMessage: string | null;
  currentPage: number;
  onPageChange: (page: number) => void;
  onPickFile: () => void;
  onLoadSample: () => void;
  isDraggingGlobal: boolean;
}

const ZOOM_LEVELS = [
  { id: 'fit', label: 'Fit' },
  { id: '100', label: '100%' },
  { id: '140', label: '140%' },
] as const;

type ZoomMode = (typeof ZOOM_LEVELS)[number]['id'];

export const PagePreviewStage: React.FC<PagePreviewStageProps> = ({
  loadedPdf,
  preview,
  isLoadingFile,
  loadingStatus,
  isRenderingPreview,
  errorMessage,
  currentPage,
  onPageChange,
  onPickFile,
  onLoadSample,
  isDraggingGlobal,
}) => {
  const [viewMode, setViewMode] = useState<PreviewMode>('scanned');
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const compareContainerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingSplitRef = useRef(false);

  const updateSplitFromClientX = (clientX: number) => {
    const el = compareContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.max(5, Math.min(95, ratio)));
  };

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingSplitRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSplitFromClientX(e.clientX);
  };

  const handleSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplitRef.current) return;
    updateSplitFromClientX(e.clientX);
  };

  const handleSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingSplitRef.current) {
      isDraggingSplitRef.current = false;
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const cycleZoom = (delta: number) => {
    const idx = ZOOM_LEVELS.findIndex((z) => z.id === zoomMode);
    const next = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, idx + delta));
    setZoomMode(ZOOM_LEVELS[next].id);
  };

  // Empty state: crisp desktop dropzone occupying the primary document viewport
  if (!loadedPdf) {
    return (
      <section
        aria-label="Upload PDF"
        className="relative flex-1 flex flex-col items-center justify-center bg-[#EEF1F5] dark:bg-[#0B1120] p-6 sm:p-10 min-h-[460px] lg:min-h-0 overflow-auto"
      >
        <div
          className={`w-full max-w-2xl rounded-xl border-2 border-dashed transition-colors duration-150 px-8 py-14 sm:px-14 sm:py-16 text-center ${
            isDraggingGlobal
              ? 'border-blue-600 dark:border-blue-400 bg-blue-50/70 dark:bg-blue-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600'
          }`}
        >
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80">
            {isLoadingFile ? (
              <Loader2 className="h-6 w-6 animate-spin text-blue-700 dark:text-blue-400" />
            ) : (
              <FileUp className="h-6 w-6 text-slate-700 dark:text-slate-200" />
            )}
          </div>

          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
            {isLoadingFile
              ? loadingStatus || 'Reading files...'
              : 'Drop documents or images to flatten and scan'}
          </h1>

          <p className="mt-3 mx-auto max-w-lg text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
            A web application that converts one or multiple digital PDFs into flattened,
            non-copyable PDFs with a realistic printed-and-scanned appearance—entirely locally in
            the browser.
          </p>

          {errorMessage && (
            <p
              role="alert"
              className="mt-5 text-sm font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 rounded-lg px-4 py-2.5 inline-block"
            >
              {errorMessage}
            </p>
          )}

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onPickFile}
              disabled={isLoadingFile}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-medium hover:bg-blue-800 dark:hover:bg-blue-500 active:scale-[0.99] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileUp className="h-4 w-4" />
              Choose Files
            </button>

            <button
              type="button"
              onClick={onLoadSample}
              disabled={isLoadingFile}
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/80 hover:text-slate-900 dark:hover:text-white active:scale-[0.99] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              Try Sample Invoice
            </button>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
            <p>
              PDF · Word (.doc, .docx) · RTF · ODT · PowerPoint (.pptx) · Excel &amp; CSV · Images · HTML · Markdown · Text
            </p>
            <p className="text-slate-400 dark:text-slate-500">
              Non-PDF files convert to PDF locally before scanning · Press Ctrl+O / ⌘O to open
            </p>
          </div>
        </div>
      </section>
    );
  }

  const pageWidthStyle =
    zoomMode === 'fit'
      ? 'max-h-[calc(100vh-244px)] w-auto max-w-full'
      : zoomMode === '100'
        ? 'w-[720px] max-w-none h-auto'
        : 'w-[1000px] max-w-none h-auto';

  return (
    <section
      aria-label="Document Preview"
      className="relative flex-1 flex flex-col bg-[#EBEEF3] dark:bg-[#0B1120] min-w-0 min-h-[520px] lg:min-h-0"
    >
      {/* Top Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
        {/* View Mode Segmented Switch */}
        <div
          role="tablist"
          aria-label="Preview mode"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
        >
          {(
            [
              { id: 'scanned', label: 'Scanned Output' },
              { id: 'compare', label: 'Split Compare' },
              { id: 'original', label: 'Original Digital' },
            ] as const
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setViewMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                  active
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Quiet Unboxed Document Metadata */}
        <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {loadedPdf.sourceFormat !== 'pdf' && (
            <>
              <span>{getFormatLabel(loadedPdf.sourceFormat)} → PDF</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{loadedPdf.paperLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            {loadedPdf.pageCount} {loadedPdf.pageCount === 1 ? 'page' : 'pages'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Original {formatBytes(loadedPdf.originalBytes)}</span>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => cycleZoom(-1)}
            disabled={zoomMode === 'fit'}
            aria-label="Zoom out"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>

          <div className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 dark:bg-slate-800 p-0.5">
            {ZOOM_LEVELS.map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => setZoomMode(z.id)}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer ${
                  zoomMode === z.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => cycleZoom(1)}
            disabled={zoomMode === '140'}
            aria-label="Zoom in"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Document Lightboard Canvas */}
      <div className="relative flex-1 overflow-auto flex items-center justify-center p-6 sm:p-8">
        {isLoadingFile && loadingStatus && (
          <div
            role="status"
            className="absolute top-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-sm"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
            {loadingStatus}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="absolute top-4 left-1/2 -translate-x-1/2 z-20 rounded-lg bg-red-50 dark:bg-red-950/90 border border-red-200 dark:border-red-800 px-4 py-2 text-sm text-red-700 dark:text-red-200 font-medium shadow-sm"
          >
            {errorMessage}
          </div>
        )}

        {!preview ? (
          <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin text-blue-700 dark:text-blue-400" />
            <span className="text-sm font-medium">Rendering preview...</span>
          </div>
        ) : (
          <div className="relative inline-flex items-center justify-center">
            {viewMode === 'compare' ? (
              <div
                ref={compareContainerRef}
                onPointerDown={handleSplitPointerDown}
                onPointerMove={handleSplitPointerMove}
                onPointerUp={handleSplitPointerUp}
                className="relative select-none cursor-ew-resize rounded-[2px] overflow-hidden shadow-[0_14px_34px_-12px_rgba(15,23,42,0.25)] dark:shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)] ring-1 ring-slate-900/10 dark:ring-white/10 bg-white"
              >
                {/* Right layer: Scanned Output */}
                <img
                  src={preview.scannedUrl}
                  alt={`Scanned preview of page ${preview.pageNumber}`}
                  draggable={false}
                  className={`block ${pageWidthStyle} select-none`}
                />

                {/* Left clipped layer: Original Digital */}
                <img
                  src={preview.originalUrl}
                  alt={`Original digital page ${preview.pageNumber}`}
                  draggable={false}
                  style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                  className="absolute inset-0 w-full h-full object-contain select-none pointer-events-none"
                />

                {/* Split Divider Line & Handle */}
                <div
                  style={{ left: `${splitPercent}%` }}
                  className="absolute top-0 bottom-0 w-px bg-blue-700/80 dark:bg-blue-400/90 pointer-events-none"
                >
                  <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-9 w-9 rounded-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 shadow-md flex items-center justify-center text-slate-700 dark:text-slate-100">
                    <MoveHorizontal className="h-4 w-4" />
                  </div>
                </div>

                {/* Subtle Corner Labels */}
                <div className="pointer-events-none absolute top-3 left-3 px-2 py-1 rounded bg-slate-900/75 text-[11px] font-medium text-white">
                  Original
                </div>
                <div className="pointer-events-none absolute top-3 right-3 px-2 py-1 rounded bg-blue-900/80 text-[11px] font-medium text-white">
                  Scanned
                </div>
              </div>
            ) : (
              <div className="relative rounded-[2px] overflow-hidden shadow-[0_14px_34px_-12px_rgba(15,23,42,0.25)] dark:shadow-[0_18px_42px_-12px_rgba(0,0,0,0.65)] ring-1 ring-slate-900/10 dark:ring-white/10 bg-white">
                <img
                  src={viewMode === 'scanned' ? preview.scannedUrl : preview.originalUrl}
                  alt={
                    viewMode === 'scanned'
                      ? `Scanned preview of page ${preview.pageNumber}`
                      : `Original page ${preview.pageNumber}`
                  }
                  draggable={false}
                  className={`block ${pageWidthStyle} select-none`}
                />
              </div>
            )}

            {/* Subtle Rendering Update Overlay */}
            {isRenderingPreview && (
              <div className="absolute inset-0 bg-white/55 dark:bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center transition-opacity duration-150">
                <div className="inline-flex items-center gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3.5 py-2 shadow-sm text-xs font-medium text-slate-700 dark:text-slate-200">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
                  Updating preview...
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Page Navigation Bar */}
      <div className="flex items-center justify-between px-5 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {preview
            ? `Raster grid ${preview.pixelWidth} × ${preview.pixelHeight} px`
            : 'Preparing page preview'}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage <= 1 || isRenderingPreview}
            aria-label="Previous page"
            className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span className="min-w-[84px] text-center text-xs font-medium text-slate-700 dark:text-slate-200 font-mono tabular-nums">
            Page {currentPage} / {loadedPdf.pageCount}
          </span>

          <button
            type="button"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage >= loadedPdf.pageCount || isRenderingPreview}
            aria-label="Next page"
            className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
          {viewMode === 'compare'
            ? 'Drag divider to compare'
            : viewMode === 'scanned'
              ? 'Exact output preview'
              : 'Source digital page'}
        </div>
      </div>
    </section>
  );
};
