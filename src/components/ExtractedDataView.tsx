import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Search } from 'lucide-react';
import type { ExtractionResult } from '../types.ts';

interface ExtractedDataViewProps {
  extractionResult: ExtractionResult | null;
  isExtracting: boolean;
  onExportMergedPdf: () => void;
  isExportingPdf: boolean;
}

export function ExtractedDataView({
  extractionResult,
  isExtracting,
  onExportMergedPdf,
  isExportingPdf,
}: ExtractedDataViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedSource, setSelectedSource] = useState('All');

  const categories = useMemo(() => {
    if (!extractionResult) return ['All'];
    const set = new Set(extractionResult.items.map((i) => i.category));
    return ['All', ...Array.from(set)];
  }, [extractionResult]);

  const sources = useMemo(() => {
    if (!extractionResult) return ['All'];
    const set = new Set(extractionResult.items.map((i) => i.sourceFile));
    return ['All', ...Array.from(set)];
  }, [extractionResult]);

  const filteredItems = useMemo(() => {
    if (!extractionResult) return [];
    const q = searchQuery.trim().toLowerCase();
    return extractionResult.items.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (selectedSource !== 'All' && item.sourceFile !== selectedSource) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.value.toLowerCase().includes(q) ||
        item.context.toLowerCase().includes(q) ||
        item.sourceFile.toLowerCase().includes(q)
      );
    });
  }, [extractionResult, searchQuery, selectedCategory, selectedSource]);

  const downloadCsv = () => {
    if (!extractionResult) return;
    const escapeCell = (s: string) => `"${(s || '').replace(/"/g, '""')}"`;
    const rows = [
      ['Source File', 'Category', 'Label', 'Value', 'Context'].map(escapeCell).join(','),
      ...filteredItems.map((i) =>
        [i.sourceFile, i.category, i.label, i.value, i.context].map(escapeCell).join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'extracted-data.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadJson = () => {
    if (!extractionResult) return;
    const blob = new Blob([JSON.stringify(extractionResult, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'extracted-data.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isExtracting) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="flex h-11 items-center gap-4 border-b border-slate-100 px-4 last:border-b-0"
            >
              <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200" />
              <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200" />
              <div className="h-3.5 flex-1 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!extractionResult) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-8 py-14 text-center">
        <FileSpreadsheet className="mx-auto h-9 w-9 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">No extracted data yet</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
          Upload one or more files, ensure "Extract relevant data" is checked in the task list,
          and click Run Selected Tasks.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Extracted Data Inventory</h2>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {extractionResult.items.length} extracted items · {extractionResult.mergedRecords.length}{' '}
            merged records · {extractionResult.documents.length} source documents
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadCsv}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>
          <button
            type="button"
            onClick={downloadJson}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download JSON
          </button>
          <button
            type="button"
            onClick={onExportMergedPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {isExportingPdf ? 'Building PDF...' : 'Export Merged PDF'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter extracted fields, values, or context..."
            className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  selectedCategory === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {sources.length > 2 && (
            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              aria-label="Filter by source file"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              {sources.map((src) => (
                <option key={src} value={src}>
                  {src === 'All' ? 'All Source Files' : src}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Extracted Items Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-2.5">Category</th>
              <th className="px-4 py-2.5">Field / Label</th>
              <th className="px-4 py-2.5">Extracted Value</th>
              <th className="px-4 py-2.5">Context</th>
              <th className="px-4 py-2.5 text-right">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No extracted records match your current filter.
                </td>
              </tr>
            ) : (
              filteredItems.map((item, idx) => (
                <tr
                  key={`${item.id}-${idx}`}
                  className="transition-colors hover:bg-slate-50/80"
                >
                  <td className="px-4 py-2.5 align-top font-medium text-slate-700 whitespace-nowrap">
                    {item.category}
                  </td>
                  <td className="px-4 py-2.5 align-top font-medium text-slate-900">
                    {item.label}
                  </td>
                  <td className="px-4 py-2.5 align-top text-slate-800 font-mono text-[11px] tabular-nums">
                    {item.value}
                  </td>
                  <td className="px-4 py-2.5 align-top text-slate-600 max-w-md">
                    {item.context}
                  </td>
                  <td className="px-4 py-2.5 align-top text-right text-slate-500 whitespace-nowrap">
                    {item.sourceFile}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Merged Cross-Document Records */}
      {extractionResult.mergedRecords.length > 0 && (
        <section className="space-y-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Consolidated Cross-Document Data
            </h3>
            <p className="text-xs text-slate-500">
              Unified fields merged across your uploaded source files ready for PDF export
            </p>
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Unified Field</th>
                  <th className="px-4 py-2.5">Consolidated Value</th>
                  <th className="px-4 py-2.5 text-right">Contributing Sources</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {extractionResult.mergedRecords.map((rec, i) => (
                  <tr key={`${rec.field}-${i}`} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                      {rec.field}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800 tabular-nums">
                      {rec.consolidatedValue}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-500">
                      {rec.sources.join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
