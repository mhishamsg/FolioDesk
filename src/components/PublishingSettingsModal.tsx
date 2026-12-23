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
  FlaskConical,
  Globe,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthHeaders } from '../firebase.ts';
import {
  deletePublishingIntegration,
  savePublishingIntegration,
  updatePublishingPreferences,
} from '../services/firestoreOutputs.ts';
import type {
  ApiRequestInspection,
  PublishingIntegrationRecord,
  PublishingPlatform,
  PublishingPlatformConfig,
  PublishPostStatus,
} from '../types.ts';
import { PLATFORM_INFO, PLATFORM_LIST } from '../utils/publishingPlatforms.ts';
import { safeReadJsonResponse } from '../utils/safeFetchJson.ts';
import { ApiInspectorDrawer } from './ApiInspectorDrawer.tsx';

interface PublishingSettingsModalProps {
  isOpen: boolean;
  userId: string;
  activePlatform: PublishingPlatform;
  integrations: Partial<Record<PublishingPlatform, PublishingIntegrationRecord>>;
  onSelectPlatform: (platform: PublishingPlatform) => void;
  onClose: () => void;
  onSaved: (
    platform: PublishingPlatform,
    record: PublishingIntegrationRecord | null
  ) => void;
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

export function PublishingSettingsModal({
  isOpen,
  userId,
  activePlatform,
  integrations,
  onSelectPlatform,
  onClose,
  onSaved,
}: PublishingSettingsModalProps) {
  const [selectedPlatform, setSelectedPlatform] = useState<PublishingPlatform>(activePlatform);
  const currentRecord = integrations[selectedPlatform] || null;

  const [siteUrl, setSiteUrl] = useState('');
  const [accountLabel, setAccountLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);

  // Provider-specific fields
  const [collectionId, setCollectionId] = useState('');
  const [blogId, setBlogId] = useState('');
  const [publicationId, setPublicationId] = useState('');
  const [showWebflowFields, setShowWebflowFields] = useState(false);
  const [nameField, setNameField] = useState('name');
  const [slugField, setSlugField] = useState('slug');
  const [bodyField, setBodyField] = useState('post-body');
  const [excerptField, setExcerptField] = useState('post-summary');
  const [imageField, setImageField] = useState('main-image');

  const [dryRun, setDryRun] = useState(false);
  const [defaultStatus, setDefaultStatus] = useState<PublishPostStatus>('draft');
  const [autoPushDraft, setAutoPushDraft] = useState(false);

  const [showWpSnippet, setShowWpSnippet] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewInspection, setPreviewInspection] = useState<ApiRequestInspection | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedPlatform(activePlatform);
    }
  }, [isOpen, activePlatform]);

  useEffect(() => {
    if (!isOpen) return;
    const rec = integrations[selectedPlatform];
    setSiteUrl(rec?.siteUrl || '');
    setAccountLabel(rec?.wpUsername || rec?.accountLabel || '');
    setSecret('');
    setCollectionId(rec?.config?.collectionId || '');
    setBlogId(rec?.config?.blogId || '');
    setPublicationId(rec?.config?.publicationId || '');
    setNameField(rec?.config?.nameField || 'name');
    setSlugField(rec?.config?.slugField || 'slug');
    setBodyField(rec?.config?.bodyField || 'post-body');
    setExcerptField(rec?.config?.excerptField || 'post-summary');
    setImageField(rec?.config?.imageField || 'main-image');
    setDryRun(Boolean(rec?.dryRun));
    setDefaultStatus(rec?.defaultStatus || 'draft');
    setAutoPushDraft(Boolean(rec?.autoPushDraft));
    setErrorMsg(null);
    setSuccessMsg(null);
    setPreviewInspection(null);
  }, [isOpen, selectedPlatform, integrations]);

  if (!isOpen) return null;

  const platformInfo = PLATFORM_INFO[selectedPlatform];

  const buildPlatformConfig = (): PublishingPlatformConfig | undefined => {
    if (selectedPlatform === 'webflow') {
      return {
        collectionId: collectionId.trim(),
        nameField: nameField.trim() || 'name',
        slugField: slugField.trim() || 'slug',
        bodyField: bodyField.trim() || 'post-body',
        excerptField: excerptField.trim() || 'post-summary',
        imageField: imageField.trim() || 'main-image',
      };
    }
    if (selectedPlatform === 'shopify' || selectedPlatform === 'blogger') {
      return { blogId: blogId.trim() };
    }
    if (selectedPlatform === 'beehiiv' || selectedPlatform === 'hashnode') {
      return { publicationId: publicationId.trim() };
    }
    return undefined;
  };

  const handleTogglePreference = async (patch: {
    autoPushDraft?: boolean;
    defaultStatus?: PublishPostStatus;
    dryRun?: boolean;
  }) => {
    if (typeof patch.autoPushDraft === 'boolean') setAutoPushDraft(patch.autoPushDraft);
    if (patch.defaultStatus) setDefaultStatus(patch.defaultStatus);
    if (typeof patch.dryRun === 'boolean') setDryRun(patch.dryRun);

    if (!currentRecord) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await updatePublishingPreferences(userId, selectedPlatform, patch);
      onSaved(selectedPlatform, {
        ...currentRecord,
        ...patch,
        updatedAtMs: Date.now(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to update publishing preference.'
      );
    }
  };

  const handleTestPreview = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsTesting(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/publishing/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          platform: selectedPlatform,
          siteUrl: siteUrl.trim() || currentRecord?.siteUrl,
          accountLabel: accountLabel.trim() || currentRecord?.accountLabel,
          secret: secret.trim() || undefined,
          config: buildPlatformConfig() || currentRecord?.config,
          integration: !secret.trim() && currentRecord ? currentRecord : undefined,
          payloadOverrides: {
            status: defaultStatus,
          },
        }),
      });
      const data = await safeReadJsonResponse<{
        error?: string;
        inspection?: ApiRequestInspection;
      }>(res, 'Failed to build API payload preview.');
      if (!data.inspection) {
        throw new Error(data.error || 'Preview generation returned an empty response.');
      }
      setPreviewInspection(data.inspection);
      setSuccessMsg(
        `Payload preview generated for ${platformInfo.shortLabel} (${defaultStatus.toUpperCase()}). Inspect the exact endpoint, masked headers, and request body below.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to preview payload.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!dryRun && !secret.trim()) {
      setErrorMsg(
        `Please enter your ${platformInfo.shortLabel} credential, or enable Dry Run (Sandbox Mode) to test without a live key.`
      );
      return;
    }

    setIsSaving(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/publishing/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          platform: selectedPlatform,
          siteUrl: siteUrl.trim(),
          accountLabel: accountLabel.trim(),
          secret: secret.trim(),
          config: buildPlatformConfig(),
          dryRun,
        }),
      });

      const data = await safeReadJsonResponse<{
        error?: string;
        verified?: boolean;
        dryRun?: boolean;
        accountLabel?: string;
        config?: PublishingPlatformConfig;
        envelope?: {
          platform: PublishingPlatform;
          siteUrl: string;
          siteHost: string;
          accountLabel: string;
          encryptedSecret: string;
          iv: string;
          authTag: string;
          keyVersion: string;
          usesPersistentSecret: boolean;
        };
      }>(res, `Failed to verify ${platformInfo.shortLabel} credentials.`);

      if (!data.envelope) {
        throw new Error(data.error || `Failed to save ${platformInfo.shortLabel} connection.`);
      }

      const saved = await savePublishingIntegration({
        userId,
        platform: selectedPlatform,
        siteUrl: data.envelope.siteUrl,
        siteHost: data.envelope.siteHost,
        accountLabel: data.envelope.accountLabel,
        encryptedSecret: data.envelope.encryptedSecret,
        iv: data.envelope.iv,
        authTag: data.envelope.authTag,
        keyVersion: data.envelope.keyVersion,
        autoPushDraft,
        defaultStatus,
        dryRun,
        config: data.config || buildPlatformConfig(),
      });

      onSaved(selectedPlatform, saved);
      onSelectPlatform(selectedPlatform);
      setSecret('');
      setSuccessMsg(
        `${
          dryRun ? 'Sandbox Dry-Run configuration saved' : 'Verified & connected'
        } for ${platformInfo.shortLabel} (${saved.siteHost}).${
          data.envelope.usesPersistentSecret
            ? ' Encrypted with persistent server key.'
            : ' Configure WORDPRESS_CREDENTIAL_SECRET in Secrets so saved keys persist across server restarts.'
        }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save publishing connection.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsDisconnecting(true);
    try {
      await deletePublishingIntegration(userId, selectedPlatform);
      onSaved(selectedPlatform, null);
      setSiteUrl('');
      setAccountLabel('');
      setSecret('');
      setCollectionId('');
      setBlogId('');
      setPublicationId('');
      setPreviewInspection(null);
      setSuccessMsg(`${platformInfo.shortLabel} connection removed from your account.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to disconnect platform.');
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
      aria-labelledby="pub-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-4 w-4 text-blue-700" />
            <div>
              <h2 id="pub-modal-title" className="text-base font-semibold text-slate-900">
                Publishing Connections
              </h2>
              <p className="text-xs text-slate-500">
                Per-user encrypted API settings · Supports live publishing &amp; Dry Run sandbox testing
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close publishing settings modal"
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Platform Selector */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="pub-platform-select" className="block text-xs font-medium text-slate-800">
                Publishing Platform
              </label>
              <select
                id="pub-platform-select"
                value={selectedPlatform}
                onChange={(e) => {
                  const next = e.target.value as PublishingPlatform;
                  setSelectedPlatform(next);
                  onSelectPlatform(next);
                }}
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              >
                {PLATFORM_LIST.map((p) => {
                  const isConn = Boolean(integrations[p.id]);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.label} {isConn ? '— Connected' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pub-default-status" className="block text-xs font-medium text-slate-800">
                Default Publish Status
              </label>
              <select
                id="pub-default-status"
                value={defaultStatus}
                onChange={(e) =>
                  void handleTogglePreference({
                    defaultStatus: e.target.value === 'published' ? 'published' : 'draft',
                  })
                }
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              >
                <option value="draft">Draft (Review before live)</option>
                <option value="published">Published (Live immediately)</option>
              </select>
            </div>
          </div>

          {/* Sandbox / Dry Run Switch */}
          <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => void handleTogglePreference({ dryRun: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span className="space-y-0.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <FlaskConical className="h-3.5 w-3.5 text-blue-700" />
                  Test / Sandbox Mode (Dry Run)
                </span>
                <span className="block text-[11px] leading-relaxed text-slate-600">
                  Validates inputs, builds exact endpoint/headers/payloads, simulates an 800ms network call and error states (401, 422, 429) without a live account.
                </span>
              </span>
            </label>
          </div>

          {/* Existing Connection Bar */}
          {currentRecord && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                  <span>
                    Saved {platformInfo.shortLabel} ({currentRecord.siteHost})
                    {currentRecord.dryRun ? ' · Sandbox Mode' : ''}
                  </span>
                </div>
                <p className="text-slate-500">
                  Identifier: <span className="font-mono text-slate-700">{currentRecord.accountLabel}</span>
                  {' · '}
                  Default: <span className="uppercase">{currentRecord.defaultStatus}</span>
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

          {/* Dynamic Provider Credentials Form */}
          <form onSubmit={handleSaveSubmit} className="space-y-4">
            {selectedPlatform === 'wordpress' && (
              <>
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
                      value={accountLabel}
                      onChange={(e) => setAccountLabel(e.target.value)}
                      placeholder="editor_username"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <SecretInput
                    id="wp-secret"
                    label="Application Password"
                    value={secret}
                    onChange={setSecret}
                    show={showSecret}
                    onToggleShow={() => setShowSecret((p) => !p)}
                    required={!dryRun && !currentRecord}
                    placeholder={
                      dryRun
                        ? 'Optional in Dry Run mode'
                        : currentRecord
                          ? 'Enter password to rotate'
                          : 'xxxx xxxx xxxx xxxx xxxx xxxx'
                    }
                  />
                </div>
              </>
            )}

            {selectedPlatform === 'ghost' && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="ghost-url" className="block text-xs font-medium text-slate-800">
                    Ghost Admin API URL (HTTPS)
                  </label>
                  <input
                    id="ghost-url"
                    type="url"
                    required
                    value={siteUrl}
                    onChange={(e) => setSiteUrl(e.target.value)}
                    placeholder="https://yourblog.ghost.io"
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <SecretInput
                  id="ghost-key"
                  label="Admin API Key ({id}:{secret})"
                  value={secret}
                  onChange={setSecret}
                  show={showSecret}
                  onToggleShow={() => setShowSecret((p) => !p)}
                  required={!dryRun && !currentRecord}
                  placeholder={dryRun ? 'Optional in Dry Run (auto-minted HS256 JWT)' : '24hexId:64hexSecret'}
                />
              </div>
            )}

            {selectedPlatform === 'webflow' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="wf-collection" className="block text-xs font-medium text-slate-800">
                      CMS Collection ID
                    </label>
                    <input
                      id="wf-collection"
                      type="text"
                      required
                      value={collectionId}
                      onChange={(e) => setCollectionId(e.target.value)}
                      placeholder="65f1a2b3c4d5e6f7a8b9c0d1"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <SecretInput
                    id="wf-token"
                    label="Webflow API Token"
                    value={secret}
                    onChange={setSecret}
                    show={showSecret}
                    onToggleShow={() => setShowSecret((p) => !p)}
                    required={!dryRun && !currentRecord}
                    placeholder={dryRun ? 'Optional in Dry Run mode' : 'Bearer API token'}
                  />
                </div>

                <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
                  <button
                    type="button"
                    onClick={() => setShowWebflowFields((prev) => !prev)}
                    className="flex w-full items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900"
                  >
                    <span>CMS Field Slugs Mapping (Defaults: name, slug, post-body...)</span>
                    {showWebflowFields ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showWebflowFields && (
                    <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      <MiniField label="Title Field" value={nameField} onChange={setNameField} />
                      <MiniField label="Slug Field" value={slugField} onChange={setSlugField} />
                      <MiniField label="Body HTML Field" value={bodyField} onChange={setBodyField} />
                      <MiniField label="Summary Field" value={excerptField} onChange={setExcerptField} />
                      <MiniField label="Image URL Field" value={imageField} onChange={setImageField} />
                    </div>
                  )}
                </div>
              </>
            )}

            {selectedPlatform === 'shopify' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="shopify-domain" className="block text-xs font-medium text-slate-800">
                      Shop Domain (HTTPS)
                    </label>
                    <input
                      id="shopify-domain"
                      type="text"
                      required
                      value={siteUrl}
                      onChange={(e) => setSiteUrl(e.target.value)}
                      placeholder="https://your-store.myshopify.com"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="shopify-blog-id" className="block text-xs font-medium text-slate-800">
                      Blog ID
                    </label>
                    <input
                      id="shopify-blog-id"
                      type="text"
                      required
                      value={blogId}
                      onChange={(e) => setBlogId(e.target.value)}
                      placeholder="gid://shopify/Blog/123456789"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
                <SecretInput
                  id="shopify-token"
                  label="Admin API Access Token (X-Shopify-Access-Token)"
                  value={secret}
                  onChange={setSecret}
                  show={showSecret}
                  onToggleShow={() => setShowSecret((p) => !p)}
                  required={!dryRun && !currentRecord}
                  placeholder={dryRun ? 'Optional in Dry Run mode' : 'shpat_...'}
                />
              </>
            )}

            {(selectedPlatform === 'beehiiv' || selectedPlatform === 'hashnode') && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="pub-id" className="block text-xs font-medium text-slate-800">
                    Publication ID
                  </label>
                  <input
                    id="pub-id"
                    type="text"
                    required
                    value={publicationId}
                    onChange={(e) => setPublicationId(e.target.value)}
                    placeholder={
                      selectedPlatform === 'beehiiv' ? 'pub_00000000-0000-...' : '65a1b2c3d4e5f6...'
                    }
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <SecretInput
                  id="pub-token"
                  label={selectedPlatform === 'beehiiv' ? 'Beehiiv API Key' : 'Personal Access Token'}
                  value={secret}
                  onChange={setSecret}
                  show={showSecret}
                  onToggleShow={() => setShowSecret((p) => !p)}
                  required={!dryRun && !currentRecord}
                  placeholder={dryRun ? 'Optional in Dry Run mode' : 'Paste API token'}
                />
              </div>
            )}

            {selectedPlatform === 'blogger' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="blogger-blog-id" className="block text-xs font-medium text-slate-800">
                      Blogger Blog ID
                    </label>
                    <input
                      id="blogger-blog-id"
                      type="text"
                      required
                      value={blogId}
                      onChange={(e) => setBlogId(e.target.value)}
                      placeholder="2399953"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <SecretInput
                    id="blogger-oauth-token"
                    label="OAuth 2.0 Access Token"
                    value={secret}
                    onChange={setSecret}
                    show={showSecret}
                    onToggleShow={() => setShowSecret((p) => !p)}
                    required={!dryRun && !currentRecord}
                    placeholder={dryRun ? 'Optional in Dry Run mode' : 'ya29.a0...'}
                  />
                </div>
                <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                  Requires a Google OAuth 2.0 access token granted with the{' '}
                  <span className="font-mono text-slate-800">
                    https://www.googleapis.com/auth/blogger
                  </span>{' '}
                  scope. Your Blog ID appears in your Blogger dashboard URL after{' '}
                  <span className="font-mono text-slate-700">/blog/posts/</span>.
                </p>
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-slate-500">
              Auth: <span className="font-medium text-slate-700">{platformInfo.authSchemeLabel}</span> · {platformInfo.defaultStatusHint}
            </p>

            <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={autoPushDraft}
                onChange={(e) =>
                  void handleTogglePreference({ autoPushDraft: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                Automatically push newly generated blog articles to{' '}
                <span className="font-medium text-slate-900">{platformInfo.shortLabel}</span> as{' '}
                <span className="font-medium uppercase">{defaultStatus}</span>
                {dryRun ? ' (Dry Run)' : ''}
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleTestPreview}
                disabled={isTesting || isSaving}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                {isTesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="h-3.5 w-3.5 text-blue-700" />
                )}
                {isTesting ? 'Building Preview...' : 'Test Connection / Preview Payload'}
              </button>

              <div className="flex flex-wrap items-center gap-2">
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
                  {dryRun
                    ? 'Save Sandbox Settings'
                    : currentRecord
                      ? 'Verify & Update Credentials'
                      : 'Test & Save Connection'}
                </button>
              </div>
            </div>
          </form>

          {previewInspection && (
            <ApiInspectorDrawer
              inspection={previewInspection}
              defaultOpen={true}
              title="Payload Preview Inspector"
            />
          )}

          {selectedPlatform === 'wordpress' && (
            <div className="border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowWpSnippet((prev) => !prev)}
                className="flex w-full items-center justify-between text-left text-xs font-medium text-slate-700 hover:text-slate-900"
              >
                <span>Optional: Register social meta fields in WordPress (show_in_rest)</span>
                {showWpSnippet ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                )}
              </button>

              {showWpSnippet && (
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
          )}
        </div>
      </div>
    </div>
  );
}

function SecretInput({
  id,
  label,
  value,
  onChange,
  show,
  onToggleShow,
  required,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  show: boolean;
  onToggleShow: () => void;
  required: boolean;
  placeholder: string;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-slate-800">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          required={required}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-3 pr-9 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
        />
        <button
          type="button"
          onClick={onToggleShow}
          aria-label={show ? `Hide ${label}` : `Show ${label}`}
          className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 hover:text-slate-800"
        >
          {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

function MiniField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="space-y-1">
      <span className="block text-[11px] font-medium text-slate-600">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800 focus:border-blue-600 focus:outline-none"
      />
    </div>
  );
}
