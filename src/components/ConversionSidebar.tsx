import React from 'react';
import { Archive, CheckCircle2, Download, FileDown, Loader2, RotateCcw, X } from 'lucide-react';
import {
  BatchExportResult,
  BatchProgress,
  formatBytes,
  getDefaultZipBaseName,
  PagePreviewResult,
  triggerPdfDownload,
} from '../lib/pdfPipeline';

interface ConversionSidebarProps {
  fileCount: number;
  totalPages: number;
  totalOriginalBytes: number;
  selectedOutputName: string | null;
  onSelectedOutputNameChange: (name: string) => void;
  zipArchiveName: string;
  onZipArchiveNameChange: (name: string) => void;
  preview: PagePreviewResult | null;
  dpi: number;
  quality: number;
  onDpiChange: (dpi: number) => void;
  onQualityChange: (quality: number) => void;
  isConverting: boolean;
  progress: BatchProgress | null;
  lastExport: BatchExportResult | null;
  sessionHistory: BatchExportResult[];
  onConvert: () => void;
  onCancelConvert: () => void;
  onClearAll: () => void;
}

const DPI_PRESETS = [100, 150, 200, 300] as const;

const QUALITY_PRESETS = [
  { label: 'Compact', value: 48 },
  { label: 'Balanced', value: 72 },
  { label: 'High', value: 88 },
] as const;

function getDpiHint(dpi: number): string {
  if (dpi <= 115) return 'Smallest file size — suitable for quick email attachments.';
  if (dpi <= 175) return 'Recommended balance of crisp print legibility and compact size.';
  if (dpi <= 230) return 'Sharp detail for dense tables, stamps, and fine print.';
  return 'Archival scan resolution — largest output file size.';
}

function getQualityHint(quality: number): string {
  if (quality <= 55) return 'Strong JPEG compression for minimal PDF size.';
  if (quality <= 78) return 'Clean scan clarity with efficient compression.';
  return 'Minimal compression artifacts with larger file size.';
}

export const ConversionSidebar: React.FC<ConversionSidebarProps> = ({
  fileCount,
  totalPages,
  totalOriginalBytes,
  selectedOutputName,
  onSelectedOutputNameChange,
  zipArchiveName,
  onZipArchiveNameChange,
  preview,
  dpi,
  quality,
  onDpiChange,
  onQualityChange,
  isConverting,
  progress,
  lastExport,
  sessionHistory,
  onConvert,
  onCancelConvert,
  onClearAll,
}) => {
  const canConvert = fileCount > 0 && !isConverting;
  const isBatch = fileCount > 1;

  const estimatedTotalBytes =
    preview && totalPages > 0
      ? Math.round(preview.pageJpegBytes * totalPages * 1.015 + fileCount * 2800)
      : null;

  return (
    <aside
      aria-label="Conversion settings"
      className="w-full lg:w-[344px] xl:w-[364px] shrink-0 bg-white dark:bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 flex flex-col justify-between overflow-y-auto"
    >
      <div className="divide-y divide-slate-200/90 dark:divide-slate-800">
        {/* Section 1: Resolution (DPI) */}
        <div className="p-6">
          <div className="flex items-baseline justify-between gap-4">
            <label
              htmlFor="dpi-slider"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Resolution (DPI)
            </label>
            <span className="font-mono text-sm font-medium text-blue-700 dark:text-blue-400 tabular-nums">
              {dpi} DPI
            </span>
          </div>

          <div
            role="group"
            aria-label="DPI presets"
            className="mt-3.5 grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
          >
            {DPI_PRESETS.map((preset) => {
              const active = dpi === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={isConverting}
                  onClick={() => onDpiChange(preset)}
                  className={`py-1.5 text-xs font-medium rounded-md font-mono tabular-nums transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                    active
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            <input
              id="dpi-slider"
              type="range"
              min={72}
              max={300}
              step={2}
              value={dpi}
              disabled={isConverting}
              onChange={(e) => onDpiChange(Number(e.target.value))}
              className="scan-slider"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
              <span>72 DPI</span>
              <span>150 DPI</span>
              <span>300 DPI</span>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getDpiHint(dpi)}
          </p>
        </div>

        {/* Section 2: Compression Quality */}
        <div className="p-6">
          <div className="flex items-baseline justify-between gap-4">
            <label
              htmlFor="quality-slider"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Image Quality
            </label>
            <span className="font-mono text-sm font-medium text-blue-700 dark:text-blue-400 tabular-nums">
              {quality}%
            </span>
          </div>

          <div
            role="group"
            aria-label="Quality presets"
            className="mt-3.5 grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
          >
            {QUALITY_PRESETS.map((preset) => {
              const active = quality === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isConverting}
                  onClick={() => onQualityChange(preset.value)}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                    active
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            <input
              id="quality-slider"
              type="range"
              min={25}
              max={95}
              step={1}
              value={quality}
              disabled={isConverting}
              onChange={(e) => onQualityChange(Number(e.target.value))}
              className="scan-slider"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
              <span>25% Smallest</span>
              <span>72%</span>
              <span>95% Crisp</span>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {getQualityHint(quality)}
          </p>
        </div>

        {/* Section 3: Output Filename(s) */}
        {fileCount > 0 && (
          <div className="p-6 space-y-3.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isBatch ? 'Output Names' : 'Output Name'}
            </h2>

            {selectedOutputName !== null && (
              <div>
                <label
                  htmlFor="output-file-name"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  {isBatch ? 'Selected file name' : 'File name'}
                </label>
                <div className="flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-600 dark:focus-within:ring-blue-400 focus-within:border-transparent transition-shadow overflow-hidden">
                  <input
                    id="output-file-name"
                    type="text"
                    value={selectedOutputName}
                    disabled={isConverting}
                    onChange={(e) => onSelectedOutputNameChange(e.target.value)}
                    placeholder="document"
                    spellCheck={false}
                    className="min-w-0 flex-1 h-9 px-3 bg-transparent text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
                  />
                  <span className="h-9 px-2.5 flex items-center bg-slate-100 dark:bg-slate-800 border-l border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-500 dark:text-slate-400 select-none shrink-0">
                    .pdf
                  </span>
                </div>
              </div>
            )}

            {isBatch && (
              <div>
                <label
                  htmlFor="output-zip-name"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
                >
                  ZIP archive name
                </label>
                <div className="flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-600 dark:focus-within:ring-blue-400 focus-within:border-transparent transition-shadow overflow-hidden">
                  <input
                    id="output-zip-name"
                    type="text"
                    value={zipArchiveName}
                    disabled={isConverting}
                    onChange={(e) => onZipArchiveNameChange(e.target.value)}
                    placeholder={getDefaultZipBaseName(fileCount)}
                    spellCheck={false}
                    className="min-w-0 flex-1 h-9 px-3 bg-transparent text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
                  />
                  <span className="h-9 px-2.5 flex items-center bg-slate-100 dark:bg-slate-800 border-l border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-500 dark:text-slate-400 select-none shrink-0">
                    .zip
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Section 4: Output Summary */}
        <div className="p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Output Summary
          </h2>

          <dl className="mt-3.5 space-y-2.5 text-[13px]">
            {isBatch && (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Queue total</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                  {fileCount} files · {totalPages} pages
                </dd>
              </div>
            )}

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">
                {isBatch ? 'Estimated total' : 'Estimated size'}
              </dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                {fileCount > 0
                  ? estimatedTotalBytes !== null
                    ? `~${formatBytes(estimatedTotalBytes)}`
                    : 'Calculating...'
                  : '—'}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">
                {isBatch ? 'Original total' : 'Original size'}
              </dt>
              <dd className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                {fileCount > 0 ? formatBytes(totalOriginalBytes) : '—'}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Export format</dt>
              <dd className="text-slate-700 dark:text-slate-300">
                {isBatch ? `ZIP archive (${fileCount} PDFs)` : 'Flattened PDF'}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-slate-500 dark:text-slate-400">Text selection</dt>
              <dd className="text-slate-700 dark:text-slate-300">Disabled (Non-copyable)</dd>
            </div>
          </dl>
        </div>

        {/* Section 5: Session Exports */}
        {sessionHistory.length > 0 && (
          <div className="p-6">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Converted This Session
            </h2>
            <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
              {sessionHistory.map((item) => (
                <li
                  key={item.completedAt}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {item.fileName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {formatBytes(item.totalOutputBytes)} · {item.dpi} DPI · {item.quality}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerPdfDownload(item.url, item.fileName)}
                    aria-label={`Download ${item.fileName}`}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors shrink-0 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Pinned Bottom Action Area */}
      <div className="p-6 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-200 dark:border-slate-800 shrink-0">
        {isConverting && progress ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 min-w-0">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400 shrink-0" />
                <span className="truncate">
                  {progress.phase === 'zipping'
                    ? 'Packaging ZIP archive...'
                    : progress.totalFiles > 1
                      ? `File ${progress.fileIndex}/${progress.totalFiles} · Page ${progress.currentPage}/${progress.totalPages}`
                      : progress.phase === 'rendering'
                        ? `Scanning page ${progress.currentPage} of ${progress.totalPages}`
                        : 'Rebuilding flattened PDF...'}
                </span>
              </span>
              <span className="font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                {progress.overallPercent}%
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-700 dark:bg-blue-500 transition-transform duration-150 origin-left"
                style={{ transform: `scaleX(${Math.max(0.04, progress.overallPercent / 100)})` }}
              />
            </div>

            <button
              type="button"
              onClick={onCancelConvert}
              className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Cancel Conversion
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {lastExport && fileCount > 0 && (
              <div className="flex items-start gap-2.5 pb-1 text-xs text-slate-700 dark:text-slate-300">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    {lastExport.kind === 'zip'
                      ? `${lastExport.fileCount} scanned PDFs saved as ZIP (${formatBytes(lastExport.totalOutputBytes)})`
                      : `Saved ${lastExport.fileName} (${formatBytes(lastExport.totalOutputBytes)})`}
                  </p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {lastExport.totalPages} {lastExport.totalPages === 1 ? 'page' : 'pages'} ·{' '}
                    {lastExport.dpi} DPI · {lastExport.quality}% quality
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={onConvert}
              disabled={!canConvert}
              className="w-full inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-medium hover:bg-blue-800 dark:hover:bg-blue-500 active:scale-[0.99] transition-all duration-150 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 whitespace-nowrap cursor-pointer"
            >
              {isBatch ? <Archive className="h-4 w-4" /> : <FileDown className="h-4 w-4" />}
              {isBatch ? `Convert All ${fileCount} Files (ZIP)` : 'Convert & Download PDF'}
            </button>

            {lastExport && fileCount > 0 && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => triggerPdfDownload(lastExport.url, lastExport.fileName)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  {lastExport.kind === 'zip' ? 'Download ZIP again' : 'Download again'}
                </button>
                <button
                  type="button"
                  onClick={onClearAll}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear queue
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
