import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';
import { SourceFormat, stripFileExtension } from './documentConverters';
import { applyPrintedScanEffect, canvasToJpegBytes } from './scanEffects';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdf {
  doc: pdfjsLib.PDFDocumentProxy;
  dispose: () => Promise<void>;
  fileName: string;
  originalBytes: number;
  pageCount: number;
  firstPageWidthPt: number;
  firstPageHeightPt: number;
  paperLabel: string;
  sourceFormat: SourceFormat;
}

export interface PagePreviewResult {
  pageNumber: number;
  originalUrl: string;
  scannedUrl: string;
  pageJpegBytes: number;
  estimatedPdfBytes: number;
  pixelWidth: number;
  pixelHeight: number;
}

export interface ConversionProgress {
  phase: 'rendering' | 'assembling';
  currentPage: number;
  totalPages: number;
  percent: number;
}

export interface ConversionResult {
  blob: Blob;
  url: string;
  fileName: string;
  outputBytes: number;
  originalBytes: number;
  pageCount: number;
  dpi: number;
  quality: number;
  durationMs: number;
  completedAt: number;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function sanitizeFileBaseName(raw: string, fallback = 'document'): string {
  // Strip accidental trailing .pdf or .zip extensions before sanitizing
  const withoutExt = raw.trim().replace(/\.(pdf|zip)$/i, '');
  const cleaned = withoutExt
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')
    .trim();
  return cleaned || fallback;
}

export function getOutputPdfFilename(originalOrCustomName: string, fallback = 'document'): string {
  const base = sanitizeFileBaseName(stripFileExtension(originalOrCustomName.endsWith('.pdf') ? originalOrCustomName : `${originalOrCustomName}.pdf`), fallback);
  return `${base}.pdf`;
}

export function getDefaultZipBaseName(fileCount: number): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `ScanPress_${fileCount}_PDFs_${stamp}`;
}

export function getOutputZipFilename(customBaseName: string, fileCount: number): string {
  const fallback = getDefaultZipBaseName(fileCount);
  return `${sanitizeFileBaseName(customBaseName, fallback)}.zip`;
}

export function describePaperSize(widthPt: number, heightPt: number): string {
  const shortSide = Math.min(widthPt, heightPt);
  const longSide = Math.max(widthPt, heightPt);
  const isLandscape = widthPt > heightPt;
  const orientation = isLandscape ? ' Landscape' : '';

  const approx = (val: number, target: number, tol = 8) => Math.abs(val - target) <= tol;

  if (approx(shortSide, 612) && approx(longSide, 792)) {
    return `US Letter${orientation} (8.5 × 11 in)`;
  }
  if (approx(shortSide, 595) && approx(longSide, 842)) {
    return `A4${orientation} (210 × 297 mm)`;
  }
  if (approx(shortSide, 612) && approx(longSide, 1008)) {
    return `US Legal${orientation} (8.5 × 14 in)`;
  }
  if (approx(shortSide, 842) && approx(longSide, 1191)) {
    return `A3${orientation} (297 × 420 mm)`;
  }

  const widthIn = (widthPt / 72).toFixed(1);
  const heightIn = (heightPt / 72).toFixed(1);
  return `${widthIn} × ${heightIn} in`;
}

export async function loadPdfFromBytes(
  bytes: Uint8Array,
  fileName: string,
  options?: { sourceFormat?: SourceFormat; originalBytes?: number }
): Promise<LoadedPdf> {
  // Pass a copy because pdf.js may transfer the buffer to its worker
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const doc = await loadingTask.promise;

  const firstPage = await doc.getPage(1);
  const viewport = firstPage.getViewport({ scale: 1 });
  const paperLabel = describePaperSize(viewport.width, viewport.height);
  firstPage.cleanup();

  return {
    doc,
    dispose: () => loadingTask.destroy(),
    fileName,
    originalBytes: options?.originalBytes ?? bytes.byteLength,
    pageCount: doc.numPages,
    firstPageWidthPt: viewport.width,
    firstPageHeightPt: viewport.height,
    paperLabel,
    sourceFormat: options?.sourceFormat ?? 'pdf',
  };
}

export async function loadPdfFromFile(file: File): Promise<LoadedPdf> {
  const buffer = await file.arrayBuffer();
  return loadPdfFromBytes(new Uint8Array(buffer), file.name);
}

/**
 * Renders a single PDF page cleanly to a white-backed canvas at the specified DPI.
 */
async function renderRawPageCanvas(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  dpi: number
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  const page = await doc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = dpi / 72;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    page.cleanup();
    throw new Error('Could not acquire 2D canvas rendering context.');
  }

  // Pure white backing in case the PDF page has transparent regions
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  page.cleanup();

  return {
    canvas,
    widthPt: baseViewport.width,
    heightPt: baseViewport.height,
  };
}

/**
 * Renders an exact preview of both the original digital page and the scanned,
 * JPEG-compressed page at the selected DPI and Quality, and measures real output size.
 */
export async function renderPagePreview(
  loadedPdf: LoadedPdf,
  pageNumber: number,
  dpi: number,
  quality: number
): Promise<PagePreviewResult> {
  const { canvas: rawCanvas } = await renderRawPageCanvas(loadedPdf.doc, pageNumber, dpi);

  const originalBlob = await new Promise<Blob>((resolve, reject) => {
    rawCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to build original preview.'))),
      'image/png'
    );
  });

  const scannedCanvas = applyPrintedScanEffect(rawCanvas, pageNumber, dpi);
  const { blob: scannedBlob, bytes: scannedBytes } = await canvasToJpegBytes(
    scannedCanvas,
    quality
  );

  // Release canvas backing buffers promptly
  rawCanvas.width = 0;
  rawCanvas.height = 0;
  scannedCanvas.width = 0;
  scannedCanvas.height = 0;

  const originalUrl = URL.createObjectURL(originalBlob);
  const scannedUrl = URL.createObjectURL(scannedBlob);

  // Measured estimate: actual JPEG size of current page * pageCount + PDF container overhead
  const estimatedPdfBytes = Math.round(
    scannedBytes.byteLength * loadedPdf.pageCount * 1.015 + 2800
  );

  return {
    pageNumber,
    originalUrl,
    scannedUrl,
    pageJpegBytes: scannedBytes.byteLength,
    estimatedPdfBytes,
    pixelWidth: Math.round((loadedPdf.firstPageWidthPt / 72) * dpi),
    pixelHeight: Math.round((loadedPdf.firstPageHeightPt / 72) * dpi),
  };
}

/**
 * Converts every page of the uploaded digital PDF into a printed-and-scanned JPEG image
 * and builds a brand-new, flattened, non-selectable PDF preserving exact page geometry.
 */
export async function convertPdfToScannedPdf(
  loadedPdf: LoadedPdf,
  dpi: number,
  quality: number,
  onProgress: (progress: ConversionProgress) => void,
  signal?: AbortSignal,
  outputBaseName?: string
): Promise<ConversionResult> {
  const startedAt = performance.now();
  const totalPages = loadedPdf.pageCount;
  const outputPdf = await PDFDocument.create();

  // Strip source metadata and set clean scanner document metadata
  outputPdf.setCreator('ScanPress');
  outputPdf.setProducer('ScanPress Flattened PDF Engine');
  outputPdf.setCreationDate(new Date());

  for (let pageIndex = 1; pageIndex <= totalPages; pageIndex++) {
    if (signal?.aborted) {
      throw new DOMException('Conversion cancelled by user.', 'AbortError');
    }

    onProgress({
      phase: 'rendering',
      currentPage: pageIndex,
      totalPages,
      percent: Math.round(((pageIndex - 1) / totalPages) * 90),
    });

    // Yield to browser paint so progress updates smoothly
    await new Promise((resolve) => setTimeout(resolve, 16));

    const { canvas: rawCanvas, widthPt, heightPt } = await renderRawPageCanvas(
      loadedPdf.doc,
      pageIndex,
      dpi
    );

    if (signal?.aborted) {
      rawCanvas.width = 0;
      rawCanvas.height = 0;
      throw new DOMException('Conversion cancelled by user.', 'AbortError');
    }

    const scannedCanvas = applyPrintedScanEffect(rawCanvas, pageIndex, dpi);
    const { bytes: jpegBytes } = await canvasToJpegBytes(scannedCanvas, quality);

    // Free memory immediately per page so large PDFs stay lean
    rawCanvas.width = 0;
    rawCanvas.height = 0;
    scannedCanvas.width = 0;
    scannedCanvas.height = 0;

    const embeddedImage = await outputPdf.embedJpg(jpegBytes);
    const newPage = outputPdf.addPage([widthPt, heightPt]);
    newPage.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: widthPt,
      height: heightPt,
    });

    onProgress({
      phase: 'rendering',
      currentPage: pageIndex,
      totalPages,
      percent: Math.round((pageIndex / totalPages) * 90),
    });
  }

  if (signal?.aborted) {
    throw new DOMException('Conversion cancelled by user.', 'AbortError');
  }

  onProgress({
    phase: 'assembling',
    currentPage: totalPages,
    totalPages,
    percent: 95,
  });

  await new Promise((resolve) => setTimeout(resolve, 16));

  const pdfBytes = await outputPdf.save({ useObjectStreams: true });
  const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  onProgress({
    phase: 'assembling',
    currentPage: totalPages,
    totalPages,
    percent: 100,
  });

  const resolvedFileName = outputBaseName
    ? `${sanitizeFileBaseName(outputBaseName, stripFileExtension(loadedPdf.fileName))}.pdf`
    : getOutputPdfFilename(loadedPdf.fileName);

  return {
    blob,
    url,
    fileName: resolvedFileName,
    outputBytes: blob.size,
    originalBytes: loadedPdf.originalBytes,
    pageCount: totalPages,
    dpi,
    quality,
    durationMs: Math.round(performance.now() - startedAt),
    completedAt: Date.now(),
  };
}

export interface BatchProgress {
  fileIndex: number;
  totalFiles: number;
  fileName: string;
  phase: 'rendering' | 'assembling' | 'zipping';
  currentPage: number;
  totalPages: number;
  overallPercent: number;
}

export interface BatchExportResult {
  kind: 'single' | 'zip';
  url: string;
  fileName: string;
  totalOutputBytes: number;
  totalOriginalBytes: number;
  fileCount: number;
  totalPages: number;
  dpi: number;
  quality: number;
  completedAt: number;
}

/**
 * Packages multiple converted scanned PDFs into a single ZIP archive.
 * Uses STORE mode because JPEG-backed PDFs are already compressed, making packaging near-instant.
 */
export async function createZipBundle(
  results: ConversionResult[],
  dpi: number,
  quality: number,
  archiveBaseName?: string
): Promise<BatchExportResult> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  let totalOriginalBytes = 0;
  let totalPages = 0;

  for (const item of results) {
    totalOriginalBytes += item.originalBytes;
    totalPages += item.pageCount;

    const baseName = item.fileName;
    const count = usedNames.get(baseName) ?? 0;
    usedNames.set(baseName, count + 1);

    const uniqueName =
      count === 0
        ? baseName
        : baseName.replace(/\.pdf$/i, ` (${count + 1}).pdf`);

    zip.file(uniqueName, item.blob, { compression: 'STORE' });
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });

  const url = URL.createObjectURL(zipBlob);
  const fileName = getOutputZipFilename(archiveBaseName || '', results.length);

  return {
    kind: 'zip',
    url,
    fileName,
    totalOutputBytes: zipBlob.size,
    totalOriginalBytes,
    fileCount: results.length,
    totalPages,
    dpi,
    quality,
    completedAt: Date.now(),
  };
}

export function triggerPdfDownload(url: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

