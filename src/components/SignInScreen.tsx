import { useState } from 'react';
import { AlertCircle, FileText, HelpCircle, Lock, LogIn, X } from 'lucide-react';
import { HelpView } from './HelpView.tsx';

interface SignInScreenProps {
  onSignIn: () => void;
  onDirectSignIn?: () => void;
  hasAcceptedLocally?: boolean;
  isSigningIn: boolean;
  errorMessage: string | null;
}

export function SignInScreen({
  onSignIn,
  onDirectSignIn,
  hasAcceptedLocally = false,
  isSigningIn,
  errorMessage,
}: SignInScreenProps) {
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            FolioDesk
          </span>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">Private Document Workbench</span>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Help & User Guide"
              title="Help & User Guide"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Help & User Guide"
        >
          <div className="relative max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-6 shadow-xl">
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              aria-label="Close help dialog"
              className="absolute right-4 top-4 rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
            <HelpView onClose={() => setHelpOpen(false)} closeLabel="Close Help" />
          </div>
        </div>
      )}

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-8 space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
              <Lock className="h-3.5 w-3.5" />
              <span>Private User Workspace</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Sign in with Google to open your document workspace
            </h1>
            <p className="text-xs leading-relaxed text-slate-600">
              Each user gets an isolated workspace. Uploaded files are processed in memory during
              your run, and your extracted data, reports, and blog drafts are saved privately under
              your account.
            </p>
          </div>

          <ul className="space-y-2 border-y border-slate-100 py-4 text-xs text-slate-700">
            <li className="flex items-start gap-2">
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>Extract structured records, generate reports, and export merged PDFs</span>
            </li>
            <li className="flex items-start gap-2">
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>Create category-grounded blog articles with cross-linked references</span>
            </li>
            <li className="flex items-start gap-2">
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
              <span>Review, reload, or delete your private saved runs in My Outputs</span>
            </li>
          </ul>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="flex w-full items-center justify-center gap-2.5 rounded-md bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
            </button>

            {!hasAcceptedLocally && onDirectSignIn && (
              <p className="text-center text-[11px] text-slate-500">
                Already registered before?{' '}
                <button
                  type="button"
                  onClick={onDirectSignIn}
                  disabled={isSigningIn}
                  className="font-medium text-blue-700 hover:underline disabled:opacity-50"
                >
                  Sign in directly
                </button>
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
