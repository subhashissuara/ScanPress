import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConversionResult,
  formatBytes,
  LoadedPdf,
  triggerPdfDownload,
} from '../lib/pdfPipeline';

export interface QueuedPdfItem {
  id: string;
  pdf: LoadedPdf;
  status: 'ready' | 'converting' | 'done' | 'error';
  pageProgress?: { current: number; total: number };
  result?: ConversionResult;
  error?: string;
}

interface DocumentQueueRailProps {
  items: QueuedPdfItem[];
  selectedId: string | null;
  currentDpi: number;
  currentQuality: number;
  isConverting: boolean;
  onSelect: (id: string) => void;
  onAddFiles: () => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export const DocumentQueueRail: React.FC<DocumentQueueRailProps> = ({
  items,
  selectedId,
  currentDpi,
  currentQuality,
  isConverting,
  onSelect,
  onAddFiles,
  onRemoveItem,
  onClearAll,
}) => {
  const totalPages = items.reduce((sum, item) => sum + item.pdf.pageCount, 0);

  return (
    <aside
      aria-label="Queued PDF documents"
      className="w-full lg:w-[260px] xl:w-[276px] shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col max-h-[260px] lg:max-h-none min-h-0"
    >
      {/* Queue Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Documents
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {items.length}
          </span>
        </div>

        <button
          type="button"
          disabled={isConverting}
          onClick={onAddFiles}
          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Files
        </button>
      </div>

      {/* Scrollable Document List */}
      <ul className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
        {items.map((item) => {
          const isSelected = item.id === selectedId;
          const isStale =
            item.status === 'done' &&
            item.result &&
            (item.result.dpi !== currentDpi || item.result.quality !== currentQuality);

          return (
            <li key={item.id}>
              <div
                onClick={() => onSelect(item.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(item.id);
                  }
                }}
                aria-current={isSelected ? 'true' : undefined}
                className={`group px-4 py-3 flex items-start justify-between gap-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                  isSelected
                    ? 'bg-blue-50/75 dark:bg-blue-950/45 text-slate-900 dark:text-slate-50'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isSelected
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span
                      title={item.pdf.fileName}
                      className={`text-[13px] truncate ${
                        isSelected
                          ? 'font-semibold text-slate-900 dark:text-slate-50'
                          : 'font-medium text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {item.pdf.fileName}
                    </span>
                  </div>

                  <p className="mt-1 pl-[22px] text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {item.pdf.sourceFormat === 'word' ? 'Word → PDF · ' : ''}
                    {item.pdf.pageCount} {item.pdf.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                    {formatBytes(item.pdf.originalBytes)}
                  </p>

                  {item.status === 'converting' && (
                    <p className="mt-1.5 pl-[22px] inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-700 dark:text-blue-400 tabular-nums">
                      <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                      {item.pageProgress
                        ? `Scanning page ${item.pageProgress.current}/${item.pageProgress.total}`
                        : 'Scanning...'}
                    </p>
                  )}

                  {item.status === 'done' && item.result && (
                    <p
                      className={`mt-1.5 pl-[22px] inline-flex items-center gap-1.5 text-[11px] font-medium tabular-nums ${
                        isStale
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      {isStale
                        ? `Previous (${formatBytes(item.result.outputBytes)})`
                        : `Done · ${formatBytes(item.result.outputBytes)}`}
                    </p>
                  )}

                  {item.status === 'error' && (
                    <p className="mt-1.5 pl-[22px] inline-flex items-center gap-1.5 text-[11px] font-medium text-red-700 dark:text-red-400">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span className="truncate">{item.error || 'Conversion failed'}</span>
                    </p>
                  )}
                </div>

                {/* Inline Row Controls */}
                <div
                  className="flex items-center gap-0.5 shrink-0 pt-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {item.status === 'done' && item.result && (
                    <button
                      type="button"
                      onClick={() => triggerPdfDownload(item.result!.url, item.result!.fileName)}
                      aria-label={`Download ${item.result.fileName}`}
                      title="Download scanned PDF"
                      className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-100/60 dark:hover:bg-blue-950/60 transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isConverting}
                    onClick={() => onRemoveItem(item.id)}
                    aria-label={`Remove ${item.pdf.fileName}`}
                    title="Remove from queue"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-30 transition-colors cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Queue Footer Summary */}
      <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0">
        <span className="tabular-nums">
          {items.length} {items.length === 1 ? 'file' : 'files'} · {totalPages}{' '}
          {totalPages === 1 ? 'page' : 'pages'}
        </span>

        <button
          type="button"
          disabled={isConverting}
          onClick={onClearAll}
          className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-35 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="h-3 w-3" />
          Clear
        </button>
      </div>
    </aside>
  );
};
