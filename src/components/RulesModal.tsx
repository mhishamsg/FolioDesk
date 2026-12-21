import { X } from 'lucide-react';
import type { BlogRuleSet } from '../types.ts';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: BlogRuleSet[];
  activeRuleId: string;
  onSelectRule: (id: BlogRuleSet['id']) => void;
}

export function RulesModal({
  isOpen,
  onClose,
  rules,
  activeRuleId,
  onSelectRule,
}: RulesModalProps) {
  if (!isOpen) return null;

  const activeRule = rules.find((r) => r.id === activeRuleId) || rules[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div className="flex max-h-[86vh] w-full max-w-3xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="rules-modal-title" className="text-lg font-semibold text-slate-900">
              Blog Generation Rule Specifications
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Loaded directly from uploaded Markdown rule files in workspace assets
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            aria-label="Close rules dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
          {rules.map((rule) => {
            const active = rule.id === activeRule?.id;
            return (
              <button
                key={rule.id}
                type="button"
                onClick={() => onSelectRule(rule.id)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {rule.label}
              </button>
            );
          })}
        </div>

        {activeRule && (
          <div className="flex-1 overflow-y-auto px-6 py-5">
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono text-slate-700">{activeRule.filename}</span>
              <span aria-hidden="true">·</span>
              <span>{activeRule.description}</span>
            </div>
            <pre className="whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
              {activeRule.content}
            </pre>
          </div>
        )}

        <div className="flex items-center justify-end border-t border-slate-200 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
