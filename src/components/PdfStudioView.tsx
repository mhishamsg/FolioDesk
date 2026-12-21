import { ArrowDown, ArrowUp, Download, FilePlus2, Layers } from 'lucide-react';
import type { ExtractionResult, GeneratedReport, UploadedFileMeta } from '../types.ts';

interface PdfStudioViewProps {
  files: UploadedFileMeta[];
  onMoveFile: (index: number, direction: -1 | 1) => void;
  onUpdatePageRange: (id: string, range: string) => void;
  includeCover: boolean;
  onToggleCover: (val: boolean) => void;
  includeDividers: boolean;
  onToggleDividers: (val: boolean) => void;
  extractionResult: ExtractionResult | null;
  report: GeneratedReport | null;
  mergedDataPdfUrl: string | null;
  isExportingDataPdf: boolean;
  onGenerateDataPdf: () => void;
  combinedPdfUrl: string | null;
  combinedTotalPages: number | null;
  combinedBreakdown: { name: string; pages: number }[];
  isMergingPdfs: boolean;
  onMergePdfs: () => void;
}

export function PdfStudioView({
  files,
  onMoveFile,
  onUpdatePageRange,
  includeCover,
  onToggleCover,
  includeDividers,
  onToggleDividers,
  extractionResult,
  report,
  mergedDataPdfUrl,
  isExportingDataPdf,
  onGenerateDataPdf,
  combinedPdfUrl,
  combinedTotalPages,
  combinedBreakdown,
  isMergingPdfs,
  onMergePdfs,
}: PdfStudioViewProps) {
  const canExportDataPdf = Boolean(extractionResult || report);

  return (
    <div className="space-y-10">
      {/* Workflow A: Merge Data & Export to PDF */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              01. Merged Data &amp; Report PDF Export
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Compiles extracted records, consolidated fields, and report narrative into a paginated PDF
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGenerateDataPdf}
              disabled={!canExportDataPdf || isExportingDataPdf}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              {isExportingDataPdf
                ? 'Generating PDF...'
                : mergedDataPdfUrl
                  ? 'Rebuild Data PDF'
                  : 'Build Data PDF'}
            </button>
            {mergedDataPdfUrl && (
              <a
                href={mergedDataPdfUrl}
                download="merged-data-report.pdf"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Data PDF
              </a>
            )}
          </div>
        </div>

        {!canExportDataPdf ? (
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-800">
              No extracted data or report available yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Run "Extract relevant data" or "Generate report" first to populate the merged data PDF.
            </p>
          </div>
        ) : mergedDataPdfUrl ? (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <iframe
              src={mergedDataPdfUrl}
              title="Merged Data Report PDF Preview"
              className="h-[520px] w-full border-0"
            />
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-10 text-center">
            <p className="text-sm text-slate-700">
              Ready to compile {extractionResult?.items.length || 0} extracted items
              {report ? ' and your synthesized report' : ''} into a clean PDF.
            </p>
          </div>
        )}
      </section>

      {/* Workflow B: Merge PDFs & Combine Multiple Documents */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              02. Merge PDFs &amp; Combine Multiple Documents
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Combines PDFs, Word (.docx), Markdown, text, CSV, and PNG/JPG files in exact queue order
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onMergePdfs}
              disabled={files.length === 0 || isMergingPdfs}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50"
            >
              <Layers className="h-3.5 w-3.5" />
              {isMergingPdfs
                ? 'Combining Files...'
                : combinedPdfUrl
                  ? 'Rebuild Combined PDF'
                  : 'Merge & Combine Files'}
            </button>
            {combinedPdfUrl && (
              <a
                href={combinedPdfUrl}
                download="combined-documents.pdf"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Combined PDF
              </a>
            )}
          </div>
        </div>

        {/* Merge Order & Options */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="text-xs font-semibold text-slate-800">Merge Sequence &amp; Page Ranges</div>
              {files.length === 0 ? (
                <p className="py-4 text-xs text-slate-500">
                  Upload PDFs or documents in the sidebar to arrange their merge sequence.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {files.map((item, idx) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-900">
                          {idx + 1}. {item.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {item.ext.toUpperCase()} · {(item.size / 1024).toFixed(1)} KB
                          {item.pageCount ? ` · ${item.pageCount} pages` : ''}
                        </div>
                      </div>

                      {item.ext === 'pdf' && (
                        <input
                          type="text"
                          value={item.pageRange || ''}
                          onChange={(e) => onUpdatePageRange(item.id, e.target.value)}
                          placeholder="All (e.g. 1-3)"
                          aria-label={`Page range for ${item.name}`}
                          className="w-24 rounded border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                        />
                      )}

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onMoveFile(idx, -1)}
                          disabled={idx === 0}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                          aria-label={`Move ${item.name} up`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveFile(idx, 1)}
                          disabled={idx === files.length - 1}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                          aria-label={`Move ${item.name} down`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="border-t border-slate-100 pt-3 space-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCover}
                    onChange={(e) => onToggleCover(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Include table-of-contents cover page
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDividers}
                    onChange={(e) => onToggleDividers(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Insert section divider page before each file
                </label>
              </div>
            </div>

            {combinedBreakdown.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Combined Output Breakdown</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {combinedTotalPages} total pages
                  </span>
                </div>
                <ul className="mt-2.5 divide-y divide-slate-100 text-xs">
                  {combinedBreakdown.map((b, i) => (
                    <li key={`${b.name}-${i}`} className="flex items-center justify-between py-1.5">
                      <span className="truncate text-slate-700">{b.name}</span>
                      <span className="ml-3 shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                        {b.pages} pg{b.pages === 1 ? '' : 's'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            {combinedPdfUrl ? (
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <iframe
                  src={combinedPdfUrl}
                  title="Combined Documents PDF Preview"
                  className="h-[560px] w-full border-0"
                />
              </div>
            ) : (
              <div className="flex h-[320px] flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-6 text-center">
                <Layers className="h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm font-medium text-slate-800">
                  Combined PDF preview will appear here
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Arrange your documents on the left and click "Merge &amp; Combine Files" or run the
                  task checklist.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
