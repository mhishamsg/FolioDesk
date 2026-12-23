import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../firebase.ts';
import {
  deleteWordPressIntegration,
  saveWordPressIntegration,
  updateWordPressAutoPush,
} from '../services/firestoreOutputs.ts';
import type { WordPressIntegrationRecord } from '../types.ts';
import { safeReadJsonResponse } from '../utils/safeFetchJson.ts';

interface WordPressModalProps {
  isOpen: boolean;
  userId: string;
  integration: WordPressIntegrationRecord | null;
  onClose: () => void;
  onSaved: (record: WordPressIntegrationRecord | null) => void;
}

const WP_REGISTER_META_SNIPPET = `add_action('init', function () {
  $fields = array(
    'foliodesk_social_post',
    'foliodesk_hashtags',
    'foliodesk_category',
    'foliodesk_rule_file',
    'foliodesk_verification',
  );
  foreach ($fields as $key) {
    register_post_meta('post', $key, array(
      'type'         => 'string',
      'single'       => true,
      'show_in_rest' => true,
      'auth_callback' => function () {
        return current_user_can('edit_posts');
      },
    ));
  }
});`;

export function WordPressModal({
  isOpen,
  userId,
  integration,
  onClose,
  onSaved,
}: WordPressModalProps) {
  const [siteUrl, setSiteUrl] = useState('');
  const [wpUsername, setWpUsername] = useState('');
  const [applicationPassword, setApplicationPassword] = useState('');
  const [autoPushDraft, setAutoPushDraft] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showSnippet, setShowSnippet] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSiteUrl(integration?.siteUrl || '');
    setWpUsername(integration?.wpUsername || '');
    setApplicationPassword('');
    setAutoPushDraft(integration ? integration.autoPushDraft : true);
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [isOpen, integration]);

  if (!isOpen) return null;

  const handleToggleAutoPushOnly = async (checked: boolean) => {
    setAutoPushDraft(checked);
    if (!integration) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await updateWordPressAutoPush(userId, checked);
      onSaved({ ...integration, autoPushDraft: checked, updatedAtMs: Date.now() });
      setSuccessMsg(
        checked
          ? 'Automatic Draft push enabled for future blog runs.'
          : 'Automatic Draft push paused. You can still push drafts manually from Blog Studio.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to update auto-push preference.'
      );
    }
  };

  const handleConnectSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!siteUrl.trim() || !wpUsername.trim() || !applicationPassword.trim()) {
      setErrorMsg('Site URL, WordPress username, and Application Password are required.');
      return;
    }

    setIsSaving(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/wordpress/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          siteUrl: siteUrl.trim(),
          wpUsername: wpUsername.trim(),
          applicationPassword: applicationPassword.trim(),
        }),
      });

      const data = await safeReadJsonResponse<{
        error?: string;
        wpDisplayName?: string;
        envelope?: {
          siteUrl: string;
          siteHost: string;
          wpUsername: string;
          encryptedPassword: string;
          iv: string;
          authTag: string;
          keyVersion: string;
          usesPersistentSecret: boolean;
        };
      }>(res, 'Failed to verify WordPress credentials.');

      if (!data.envelope) {
        throw new Error(data.error || 'Failed to verify WordPress credentials.');
      }

      const saved = await saveWordPressIntegration({
        userId,
        siteUrl: data.envelope.siteUrl,
        siteHost: data.envelope.siteHost,
        wpUsername: data.envelope.wpUsername,
        encryptedPassword: data.envelope.encryptedPassword,
        iv: data.envelope.iv,
        authTag: data.envelope.authTag,
        keyVersion: data.envelope.keyVersion,
        autoPushDraft,
      });

      onSaved(saved);
      setApplicationPassword('');
      setSuccessMsg(
        `Connected as ${data.wpDisplayName || saved.wpUsername} on ${saved.siteHost}.${
          data.envelope.usesPersistentSecret
            ? ' Encrypted with persistent server secret.'
            : ' Note: configure WORDPRESS_CREDENTIAL_SECRET in Settings > Secrets so saved credentials survive server restarts.'
        }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save WordPress connection.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsDisconnecting(true);
    try {
      await deleteWordPressIntegration(userId);
      onSaved(null);
      setSiteUrl('');
      setWpUsername('');
      setApplicationPassword('');
      setSuccessMsg('WordPress connection removed from your account.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to disconnect WordPress.');
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleCopySnippet = () => {
    navigator.clipboard.writeText(WP_REGISTER_META_SNIPPET);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wp-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-4 w-4 text-blue-700" />
            <div>
              <h2 id="wp-modal-title" className="text-base font-semibold text-slate-900">
                WordPress Connection
              </h2>
              <p className="text-xs text-slate-500">
                Optional · Scoped &amp; encrypted for your signed-in account
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close WordPress connection modal"
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {integration && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                  <span>Connected to {integration.siteHost}</span>
                </div>
                <p className="text-slate-500">
                  Username: <span className="font-mono text-slate-700">{integration.wpUsername}</span>
                  {' · '}
                  Drafts leave category Uncategorized
                </p>
              </div>

              <button
                type="button"
                onClick={handleDisconnect}
                disabled={isDisconnecting || isSaving}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
              >
                {isDisconnecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Disconnect
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <p className="leading-relaxed">{errorMsg}</p>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <p className="leading-relaxed">{successMsg}</p>
            </div>
          )}

          <form onSubmit={handleConnectSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="wp-site-url" className="block text-xs font-medium text-slate-800">
                WordPress Site URL (HTTPS)
              </label>
              <input
                id="wp-site-url"
                type="url"
                required
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
                placeholder="https://yourdomain.com"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="wp-username" className="block text-xs font-medium text-slate-800">
                  WordPress Username
                </label>
                <input
                  id="wp-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={wpUsername}
                  onChange={(e) => setWpUsername(e.target.value)}
                  placeholder="editor_username"
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="wp-app-password"
                  className="block text-xs font-medium text-slate-800"
                >
                  Application Password
                </label>
                <div className="relative">
                  <input
                    id="wp-app-password"
                    type={showPassword ? 'text' : 'password'}
                    required={!integration}
                    autoComplete="off"
                    value={applicationPassword}
                    onChange={(e) => setApplicationPassword(e.target.value)}
                    placeholder={
                      integration
                        ? 'Enter new password to rotate'
                        : 'xxxx xxxx xxxx xxxx xxxx xxxx'
                    }
                    className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide Application Password' : 'Show Application Password'}
                    className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500">
              In WordPress Admin, open <span className="font-medium text-slate-700">Users → Profile → Application Passwords</span>, create a password for FolioDesk, and paste it here. It is verified over HTTPS and AES-256-GCM encrypted before saving to your account.
            </p>

            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={autoPushDraft}
                onChange={(e) => void handleToggleAutoPushOnly(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                Automatically push generated blog articles as <span className="font-medium text-slate-900">Draft</span> (leaves category as Uncategorized; includes title, excerpt, HTML body, tags, and social meta fields)
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSaving || isDisconnecting}
                className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {integration ? 'Verify & Update Credentials' : 'Test & Save Connection'}
              </button>
            </div>
          </form>

          <div className="border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setShowSnippet((prev) => !prev)}
              className="flex w-full items-center justify-between text-left text-xs font-medium text-slate-700 hover:text-slate-900"
            >
              <span>Optional: Register social meta fields in WordPress (show_in_rest)</span>
              {showSnippet ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              )}
            </button>

            {showSnippet && (
              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">
                    Add to your child theme&apos;s <span className="font-mono">functions.php</span> or a small site plugin so WordPress saves <span className="font-mono">foliodesk_social_post</span> and editorial metadata via REST:
                  </p>
                  <button
                    type="button"
                    onClick={handleCopySnippet}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-xs font-medium text-blue-700 hover:text-blue-800"
                  >
                    {copiedSnippet ? (
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedSnippet ? 'Copied' : 'Copy PHP'}
                  </button>
                </div>
                <pre className="max-h-52 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-800">
                  {WP_REGISTER_META_SNIPPET}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
