import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FlaskConical,
  Loader2,
  Play,
  Terminal,
} from 'lucide-react';
import type { ApiRequestInspection, SimulatedErrorMode } from '../types.ts';
import { PLATFORM_INFO } from '../utils/publishingPlatforms.ts';

interface ApiInspectorDrawerProps {
  inspection: ApiRequestInspection | null;
  simulateError?: SimulatedErrorMode;
  onChangeSimulateError?: (mode: SimulatedErrorMode) => void;
  onRunDryRunSimulation?: () => void;
  isSimulating?: boolean;
  defaultOpen?: boolean;
  title?: string;
}

export function ApiInspectorDrawer({
  inspection,
  simulateError = 'none',
  onChangeSimulateError,
  onRunDryRunSimulation,
  isSimulating = false,
  defaultOpen = false,
  title = 'API Request Inspector',
}: ApiInspectorDrawerProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [copiedPart, setCopiedPart] = useState<string | null>(null);

  if (!inspection && !onRunDryRunSimulation) {
    return null;
  }

  const copyJson = (key: string, value: unknown) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    navigator.clipboard.writeText(text);
    setCopiedPart(key);
    setTimeout(() => setCopiedPart(null), 1600);
  };

  const statusOk = !inspection || (inspection.responseStatus >= 200 && inspection.responseStatus < 300);
  const platformLabel = inspection
    ? PLATFORM_INFO[inspection.platform]?.shortLabel || inspection.platform
    : 'Sandbox';

  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Terminal className="h-3.5 w-3.5 text-slate-600" />
          <span className="font-semibold text-slate-900">{title}</span>
          {inspection && (
            <>
              <span className="text-slate-400">·</span>
              <span className="font-medium text-slate-700">{platformLabel}</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-[11px] text-slate-600">
                {inspection.dryRun ? 'Dry Run' : 'Live'}
              </span>
              <span className="text-slate-400">·</span>
              <span
                className={`font-mono text-[11px] font-semibold tabular-nums ${
                  statusOk ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                HTTP {inspection.responseStatus}
              </span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                ({inspection.durationMs}ms)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500 shrink-0">
          <span>{isOpen ? 'Hide' : 'Inspect'}</span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="space-y-4 border-t border-slate-200 p-4 text-xs">
          {onChangeSimulateError && onRunDryRunSimulation && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <FlaskConical className="h-3.5 w-3.5 text-blue-700" />
                  Simulate API Error:
                </span>
                <select
                  aria-label="Simulated API error state"
                  value={simulateError}
                  onChange={(e) => onChangeSimulateError(e.target.value as SimulatedErrorMode)}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  <option value="none">None (Success 201)</option>
                  <option value="401">401 Unauthorized</option>
                  <option value="422">422 Validation Error</option>
                  <option value="429">429 Rate Limit Exceeded</option>
                </select>
              </div>

              <button
                type="button"
                onClick={onRunDryRunSimulation}
                disabled={isSimulating}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                {isSimulating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                {isSimulating ? 'Simulating (800ms)...' : 'Run Dry-Run Simulation'}
              </button>
            </div>
          )}

          {!inspection ? (
            <p className="text-xs text-slate-500">
              Run a Dry-Run Simulation or Preview Payload to inspect the exact HTTP endpoint, masked headers, JSON/GraphQL payload, and response.
            </p>
          ) : (
            <div className="space-y-3.5">
              {/* Endpoint */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Endpoint</span>
                  <button
                    type="button"
                    onClick={() => copyJson('endpoint', `${inspection.method} ${inspection.endpoint}`)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                  >
                    {copiedPart === 'endpoint' ? (
                      <Check className="h-3 w-3 text-emerald-700" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedPart === 'endpoint' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="overflow-x-auto rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-900">
                  <span className="font-semibold text-blue-700">{inspection.method}</span>{' '}
                  <span>{inspection.endpoint}</span>
                </div>
              </div>

              {/* Masked Headers */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Headers (Tokens Masked)</span>
                  <button
                    type="button"
                    onClick={() => copyJson('headers', inspection.headers)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                  >
                    {copiedPart === 'headers' ? (
                      <Check className="h-3 w-3 text-emerald-700" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedPart === 'headers' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="max-h-40 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800">
                  {JSON.stringify(inspection.headers, null, 2)}
                </pre>
              </div>

              {/* Request Payload */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Request Payload</span>
                  <button
                    type="button"
                    onClick={() => copyJson('payload', inspection.payload)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                  >
                    {copiedPart === 'payload' ? (
                      <Check className="h-3 w-3 text-emerald-700" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedPart === 'payload' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="max-h-64 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                  {JSON.stringify(inspection.payload, null, 2)}
                </pre>
              </div>

              {/* Response */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    {!statusOk && <AlertTriangle className="h-3.5 w-3.5 text-red-700" />}
                    {inspection.dryRun ? 'Simulated Response' : 'API Response'} (HTTP {inspection.responseStatus})
                  </span>
                  <button
                    type="button"
                    onClick={() => copyJson('response', inspection.responseBody)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                  >
                    {copiedPart === 'response' ? (
                      <Check className="h-3 w-3 text-emerald-700" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedPart === 'response' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre
                  className={`max-h-52 overflow-auto rounded border p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words ${
                    statusOk
                      ? 'border-slate-200 bg-slate-50 text-slate-800'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {JSON.stringify(inspection.responseBody, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
