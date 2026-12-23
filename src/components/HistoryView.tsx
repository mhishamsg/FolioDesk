import { ChevronLeft, ChevronRight, FolderOpen, History, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type { UserOutputRecord } from '../types.ts';

interface HistoryViewProps {
  items: UserOutputRecord[];
  isLoading: boolean;
  pageNumber: number;
  hasPrev: boolean;
  hasMore: boolean;
  deletingId: string | null;
  onRefresh: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onLoadOutput: (record: UserOutputRecord) => void;
  onDeleteOutput: (record: UserOutputRecord) => void;
}

const TASK_LABEL_MAP: Record<string, string> = {
  extract: 'Data Extraction',
  report: 'Report',
  merge_data_pdf: 'Merged Data PDF',
  merge_pdfs: 'PDF Merge',
  blog: 'Blog Article',
  multi_task: 'Multi-Task Run',
};

export function HistoryView({
  items,
  isLoading,
  pageNumber,
  hasPrev,
  hasMore,
  deletingId,
  onRefresh,
  onPrevPage,
  onNextPage,
  onLoadOutput,
  onDeleteOutput,
}: HistoryViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">My Outputs</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Private run history saved to your account · 20 items per page · PDF binaries are
            downloaded directly and never stored
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Refresh
        </button>
      </div>

      {isLoading && items.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-6">
          <div className="h-5 w-1/3 animate-pulse rounded bg-slate-200" />
          <div className="h-14 w-full animate-pulse rounded bg-slate-100" />
          <div className="h-14 w-full animate-pulse rounded bg-slate-100" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-8 py-14 text-center">
          <History className="mx-auto h-9 w-9 text-slate-400" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">No saved outputs yet</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Run any extraction, report, PDF export, or blog generation task to store a compact
            record in your private history.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <ul className="divide-y divide-slate-200">
            {items.map((record) => {
              const formattedDate = new Date(record.createdAtMs).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              });
              const isDeleting = deletingId === record.id;

              return (
                <li
                  key={record.id}
                  className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 text-sm">{record.title}</span>
                      <span aria-hidden="true">·</span>
                      <span>{TASK_LABEL_MAP[record.taskType] || record.taskType}</span>
                      {record.ruleCategory && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{record.ruleCategory}</span>
                        </>
                      )}
                    </div>

                    {record.summary && (
                      <p className="text-xs leading-relaxed text-slate-600 line-clamp-2">
                        {record.summary}
                      </p>
                    )}

                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formattedDate} · {record.sourceFiles.length} file
                      {record.sourceFiles.length === 1 ? '' : 's'} ({record.sourceFiles.join(', ')})
                      {record.ruleFile ? ` · Rule: ${record.ruleFile}` : ''}
                      {record.pdfSummary?.totalPages
                        ? ` · ${record.pdfSummary.totalPages} PDF pages`
                        : ''}
                      {record.publishSync?.postId
                        ? ` · ${record.publishSync.platform.toUpperCase()} ${record.publishSync.status}${record.publishSync.dryRun ? ' (Dry Run)' : ''} #${record.publishSync.postId}`
                        : record.wordpressSync?.postId
                          ? ` · WP Draft #${record.wordpressSync.postId}`
                          : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {(record.extractionData || record.reportData || record.blogData) && (
                      <button
                        type="button"
                        onClick={() => onLoadOutput(record)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open in Workspace
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDeleteOutput(record)}
                      disabled={isDeleting}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {(hasPrev || hasMore) && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              <span className="tabular-nums">Page {pageNumber}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onPrevPage}
                  disabled={!hasPrev || isLoading}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  onClick={onNextPage}
                  disabled={!hasMore || isLoading}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
