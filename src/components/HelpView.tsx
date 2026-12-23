import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Globe,
  HelpCircle,
  Search,
  X,
} from 'lucide-react';
import { HELP_PLATFORMS, HELP_SECTIONS } from '../data/helpContent.ts';

interface HelpViewProps {
  onClose?: () => void;
  closeLabel?: string;
}

export function HelpView({ onClose, closeLabel = 'Back to Workspace' }: HelpViewProps) {
  const [query, setQuery] = useState('');
  const [activeSectionId, setActiveSectionId] = useState<string>('all');

  const normalizedQuery = query.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    return HELP_SECTIONS.filter((section) => {
      if (activeSectionId !== 'all' && activeSectionId !== 'platforms' && section.id !== activeSectionId) {
        return false;
      }
      if (activeSectionId === 'platforms') return false;
      if (!normalizedQuery) return true;

      const haystack = [
        section.title,
        section.summary,
        ...section.steps,
        ...section.options.flatMap((o) => [o.name, o.description]),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [activeSectionId, normalizedQuery]);

  const filteredPlatforms = useMemo(() => {
    if (activeSectionId !== 'all' && activeSectionId !== 'platforms') {
      return [];
    }
    if (!normalizedQuery) return HELP_PLATFORMS;
    return HELP_PLATFORMS.filter((p) =>
      [p.label, p.shortLabel, p.authSchemeLabel, p.defaultStatusHint, p.requiredFields, p.notes]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery)
    );
  }, [activeSectionId, normalizedQuery]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-blue-700">
            <HelpCircle className="h-3.5 w-3.5" />
            <span>FolioDesk Documentation</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
            Help &amp; User Guide
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
            Complete reference for uploading source documents, running extraction and report tasks,
            merging PDFs, configuring category-grounded blogs, and publishing across all connected platforms.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{closeLabel}</span>
          </button>
        )}
      </div>

      {/* Search & Section Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any function, option, file limit, or platform..."
            aria-label="Search help guide"
            className="w-full rounded-md border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear help search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveSectionId('all')}
            className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              activeSectionId === 'all'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Topics
          </button>
          {HELP_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSectionId(sec.id)}
              className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                activeSectionId === sec.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {sec.number}. {sec.title.split(' ')[0].replace(/,$/, '')}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setActiveSectionId('platforms')}
            className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              activeSectionId === 'platforms'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Platforms
          </button>
        </div>
      </div>

      {/* Empty Search Result */}
      {filteredSections.length === 0 && filteredPlatforms.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-8 py-12 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">No matching guide topics</h2>
          <p className="mt-1 text-xs text-slate-500">
            Try searching for terms like &quot;PDF&quot;, &quot;Dry Run&quot;, &quot;Ghost&quot;, &quot;cross-link&quot;, or &quot;My Outputs&quot;.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setActiveSectionId('all');
            }}
            className="mt-4 rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Show All Topics
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Workflow Sections */}
          {filteredSections.map((section) => (
            <section
              key={section.id}
              className="rounded-lg border border-slate-200 bg-white p-6 space-y-5"
            >
              <div className="space-y-1 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span className="font-mono font-semibold text-blue-700">{section.number}</span>
                  <span aria-hidden="true">·</span>
                  <span>Feature Guide</span>
                </div>
                <h2 className="text-lg font-semibold text-slate-900">{section.title}</h2>
                <p className="text-sm leading-relaxed text-slate-600">{section.summary}</p>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* How to Use Steps */}
                <div className="lg:col-span-6 space-y-2.5">
                  <h3 className="text-xs font-semibold text-slate-800">How to Use</h3>
                  <ol className="space-y-2.5">
                    {section.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700">
                        <span className="w-4 shrink-0 font-mono text-xs font-semibold text-slate-400 tabular-nums">
                          {idx + 1}.
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Options & Controls Table */}
                <div className="lg:col-span-6 space-y-2.5">
                  <h3 className="text-xs font-semibold text-slate-800">Options &amp; Controls</h3>
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-slate-50/50">
                    {section.options.map((opt) => (
                      <div key={opt.name} className="px-3.5 py-2.5 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                          <span>{opt.name}</span>
                        </div>
                        <p className="pl-5 text-xs leading-relaxed text-slate-600">
                          {opt.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          ))}

          {/* Supported Publishing Platforms Reference Matrix */}
          {filteredPlatforms.length > 0 && (
            <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Globe className="h-3.5 w-3.5 text-blue-700" />
                    <span>Supported Providers · {HELP_PLATFORMS.length} integrations</span>
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Publishing Platform Credentials &amp; Behavior
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <FlaskConical className="h-3.5 w-3.5 text-blue-700" />
                  All {HELP_PLATFORMS.length} support Dry Run Sandbox &amp; API Request Inspector
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-3.5 py-2.5">Platform</th>
                      <th className="px-3.5 py-2.5">Auth Method</th>
                      <th className="px-3.5 py-2.5">Required Credentials</th>
                      <th className="px-3.5 py-2.5">Behavior &amp; Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredPlatforms.map((platform) => (
                      <tr key={platform.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-3 align-top font-semibold text-slate-900 whitespace-nowrap">
                          {platform.label}
                        </td>
                        <td className="px-3.5 py-3 align-top font-mono text-[11px] text-slate-700">
                          {platform.authSchemeLabel}
                        </td>
                        <td className="px-3.5 py-3 align-top text-slate-700">
                          {platform.requiredFields}
                        </td>
                        <td className="px-3.5 py-3 align-top text-slate-600 leading-relaxed max-w-md">
                          {platform.notes}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
