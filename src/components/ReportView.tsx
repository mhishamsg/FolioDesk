import { useState } from 'react';
import { Check, Copy, Download, FileText } from 'lucide-react';
import type { GeneratedReport } from '../types.ts';

interface ReportViewProps {
  report: GeneratedReport | null;
  isGenerating: boolean;
  onExportMergedPdf: () => void;
  isExportingPdf: boolean;
}

export function ReportView({
  report,
  isGenerating,
  onExportMergedPdf,
  isExportingPdf,
}: ReportViewProps) {
  const [copied, setCopied] = useState(false);

  const copyMarkdown = () => {
    if (!report) return;
    const lines = [
      `# ${report.title}`,
      '',
      '## Executive Summary',
      report.executiveSummary,
      '',
      ...report.sections.flatMap((s) => [
        `## ${s.heading}`,
        s.content,
        '',
        ...s.bullets.map((b) => `- ${b}`),
        '',
      ]),
      '## Key Takeaways',
      ...report.keyTakeaways.map((k) => `- ${k}`),
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (isGenerating) {
    return (
      <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-8">
        <div className="h-7 w-2/3 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
        <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100" />
        <div className="mt-6 h-5 w-1/3 animate-pulse rounded bg-slate-200" />
        <div className="h-24 w-full animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-8 py-14 text-center">
        <FileText className="mx-auto h-9 w-9 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">No report generated yet</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
          Check "Generate report from extracted data" in the task list and click Run Selected Tasks
          to synthesize a grounded report.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Synthesized Report</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Style: {report.reportStyle} · {report.sections.length} sections ·{' '}
            {report.keyTakeaways.length} key takeaways
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyMarkdown}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied Markdown' : 'Copy Markdown'}
          </button>
          <button
            type="button"
            onClick={onExportMergedPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {isExportingPdf ? 'Building PDF...' : 'Export Report PDF'}
          </button>
        </div>
      </div>

      <article className="rounded-lg border border-slate-200 bg-white p-8">
        <header className="border-b border-slate-200 pb-6">
          <h1 className="text-2xl font-bold text-slate-900 [text-wrap:balance]">{report.title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-700">{report.executiveSummary}</p>
        </header>

        <div className="divide-y divide-slate-100">
          {report.sections.map((section, idx) => (
            <section key={idx} className="py-6">
              <h2 className="text-base font-semibold text-slate-900">{section.heading}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{section.content}</p>
              {section.bullets.length > 0 && (
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-700">
                  {section.bullets.map((bullet, bIdx) => (
                    <li key={bIdx} className="leading-relaxed">
                      {bullet}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        {report.keyTakeaways.length > 0 && (
          <footer className="mt-2 border-t border-slate-200 pt-6">
            <h2 className="text-base font-semibold text-slate-900">Key Takeaways</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-700">
              {report.keyTakeaways.map((item, i) => (
                <li key={i} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </footer>
        )}
      </article>
    </div>
  );
}
