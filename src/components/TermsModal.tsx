import { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { Check, ExternalLink, Loader2, ScrollText, X } from 'lucide-react';
import { TERMS_URL } from '../services/firestoreOutputs.ts';
import { safeReadJsonResponse } from '../utils/safeFetchJson.ts';

interface TermsModalProps {
  isOpen: boolean;
  mode: 'accept' | 'view';
  isProceeding?: boolean;
  onAccept?: () => void;
  onClose: () => void;
}

interface TermsApiResponse {
  url: string;
  title: string;
  partCHtml: string;
  fullHtml: string;
}

export function TermsModal({
  isOpen,
  mode,
  isProceeding = false,
  onAccept,
  onClose,
}: TermsModalProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [termsData, setTermsData] = useState<TermsApiResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showFullPage, setShowFullPage] = useState(false);
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false);
  const [isChecked, setIsChecked] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setHasScrolledToBottom(mode === 'view');
    setIsChecked(false);
    setShowFullPage(false);

    if (termsData) return;
    setIsLoading(true);
    fetch('/api/legal/terms')
      .then((res) =>
        safeReadJsonResponse<TermsApiResponse>(res, 'Unable to load Terms & Conditions.')
      )
      .then((data: TermsApiResponse) => {
        setTermsData(data);
      })
      .catch(() => {
        setTermsData({
          url: TERMS_URL,
          title: 'Part C – Research Tool (FolioDesk) Terms & Conditions',
          partCHtml: '',
          fullHtml: '',
        });
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [isOpen, mode, termsData]);

  useEffect(() => {
    if (!isOpen || mode !== 'accept') return;
    // Reset scroll position when switching content view
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [isOpen, mode, showFullPage, termsData]);

  const sanitizedHtml = useMemo(() => {
    const raw = showFullPage ? termsData?.fullHtml : termsData?.partCHtml;
    if (!raw) return '';
    return DOMPurify.sanitize(raw, {
      ADD_ATTR: ['target', 'rel'],
    });
  }, [termsData, showFullPage]);

  const handleScroll = () => {
    if (mode !== 'accept') return;
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setHasScrolledToBottom(true);
    }
  };

  // If fallback content fits cleanly inside the container without vertical overflow, unlock scroll gate once loaded
  useEffect(() => {
    if (!isOpen || isLoading || mode !== 'accept') return;
    const timer = setTimeout(() => {
      const el = scrollRef.current;
      if (el && el.scrollHeight <= el.clientHeight + 8) {
        setHasScrolledToBottom(true);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [isOpen, isLoading, mode, sanitizedHtml]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
    >
      <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-blue-700" />
              <h2 id="terms-modal-title" className="text-sm font-semibold text-slate-900">
                Terms &amp; Conditions — FolioDesk
              </h2>
            </div>
            <p className="text-[11px] text-slate-500">
              Source:{' '}
              <a
                href={TERMS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
              >
                <span>sahafiun.com/terms-conditions/#part-c-research-tool</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close Terms & Conditions"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Optional full-page switcher */}
        {termsData?.fullHtml && termsData.fullHtml !== termsData.partCHtml && (
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-2 text-[11px] text-slate-600">
            <span>
              {showFullPage
                ? 'Showing complete Sahafiun Terms & Conditions'
                : 'Showing Part C – Research Tool (FolioDesk) Terms'}
            </span>
            <button
              type="button"
              onClick={() => setShowFullPage((v) => !v)}
              className="font-medium text-blue-700 hover:underline"
            >
              {showFullPage ? 'Jump to Part C only' : 'View full Terms page'}
            </button>
          </div>
        )}

        {/* Scrollable Terms Body */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-[340px] overflow-y-auto px-5 py-4 text-xs leading-relaxed text-slate-700"
        >
          {isLoading ? (
            <div className="flex h-full items-center justify-center gap-2 text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              <span>Loading Terms &amp; Conditions from sahafiun.com...</span>
            </div>
          ) : sanitizedHtml ? (
            <div
              className="editorial-prose max-w-none text-xs [&_h2]:mt-0 [&_h2]:text-base [&_h3]:mt-4 [&_h3]:text-sm [&_p]:text-xs [&_li]:text-xs"
              dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
            />
          ) : (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Part C – Research Tool (FolioDesk) Terms
              </h3>
              <p>
                FolioDesk is an authenticated research, document-processing, PDF-merging, and
                draft-generation tool operated by Sahafiun. By signing in with Google and using
                FolioDesk, you agree to comply with the Terms &amp; Conditions published at{' '}
                <a
                  href={TERMS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 underline"
                >
                  {TERMS_URL}
                </a>
                .
              </p>
              <p>
                Access requires Google Sign-In via Firebase Authentication. Uploaded files are
                processed transiently in memory (up to 10 MB per file / 15 files per session),
                merged PDFs download directly to your browser, and compact text/JSON metadata is
                stored privately under your Firestore user account.
              </p>
              <p>
                Outputs are AI-generated via the Google Gemini API and may contain inaccuracies; you
                remain responsible for reviewing and verifying all drafts, extractions, and merged
                documents before publication or distribution. Governed by the laws of Singapore.
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {mode === 'accept' ? (
          <div className="space-y-3 border-t border-slate-200 bg-slate-50 px-5 py-4">
            <label
              className={`flex items-start gap-2.5 text-xs ${
                hasScrolledToBottom ? 'cursor-pointer text-slate-800' : 'cursor-not-allowed text-slate-400'
              }`}
            >
              <input
                type="checkbox"
                checked={isChecked}
                disabled={!hasScrolledToBottom || isProceeding}
                onChange={(e) => setIsChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 disabled:opacity-50"
              />
              <span>
                {hasScrolledToBottom
                  ? 'I have read and accept the FolioDesk Terms & Conditions.'
                  : 'Please scroll to the bottom of the Terms & Conditions above before accepting.'}
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isProceeding}
                className="rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onAccept}
                disabled={!hasScrolledToBottom || !isChecked || isProceeding}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                {isProceeding ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {isProceeding ? 'Continuing...' : 'Accept & Continue with Google'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3">
            <a
              href={TERMS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
            >
              <span>Open full page on sahafiun.com</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
