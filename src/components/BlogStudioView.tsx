import { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FlaskConical,
  Globe,
  Link2,
  Loader2,
  PenLine,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  ApiRequestInspection,
  GeneratedBlog,
  PublishingIntegrationRecord,
  PublishingPlatform,
  PublishPostStatus,
  PublishSyncMeta,
  SimulatedErrorMode,
  WordPressSyncMeta,
} from '../types.ts';
import { PLATFORM_INFO, PLATFORM_LIST } from '../utils/publishingPlatforms.ts';
import { ApiInspectorDrawer } from './ApiInspectorDrawer.tsx';

interface BlogStudioViewProps {
  blog: GeneratedBlog | null;
  isGenerating: boolean;
  activePlatform: PublishingPlatform;
  integrations: Partial<Record<PublishingPlatform, PublishingIntegrationRecord>>;
  publishSync: PublishSyncMeta | null;
  wpSync: WordPressSyncMeta | null;
  isPublishing: boolean;
  dryRun: boolean;
  simulateError: SimulatedErrorMode;
  inspection: ApiRequestInspection | null;
  onChangePlatform: (platform: PublishingPlatform) => void;
  onToggleDryRun: (enabled: boolean) => void;
  onChangeSimulateError: (mode: SimulatedErrorMode) => void;
  onOpenRules: () => void;
  onOpenPublishSettings: () => void;
  onPublish: (opts: {
    status: PublishPostStatus;
    slug?: string;
    featuredImageUrl?: string;
    dryRun: boolean;
    simulateError: SimulatedErrorMode;
  }) => void;
  onPreviewPayload: (opts: {
    status: PublishPostStatus;
    slug?: string;
    featuredImageUrl?: string;
  }) => void;
}

export function BlogStudioView({
  blog,
  isGenerating,
  activePlatform,
  integrations,
  publishSync,
  wpSync,
  isPublishing,
  dryRun,
  simulateError,
  inspection,
  onChangePlatform,
  onToggleDryRun,
  onChangeSimulateError,
  onOpenRules,
  onOpenPublishSettings,
  onPublish,
  onPreviewPayload,
}: BlogStudioViewProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'html'>('preview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [postStatus, setPostStatus] = useState<PublishPostStatus>('draft');
  const [showPublishOptions, setShowPublishOptions] = useState(false);
  const [customSlug, setCustomSlug] = useState('');
  const [featuredImageUrl, setFeaturedImageUrl] = useState('');

  const activeIntegration = integrations[activePlatform] || null;
  const activePlatformInfo = PLATFORM_INFO[activePlatform];

  useEffect(() => {
    if (activeIntegration?.defaultStatus) {
      setPostStatus(activeIntegration.defaultStatus);
    }
  }, [activePlatform, activeIntegration?.defaultStatus]);

  const sanitizedHtml = useMemo(() => {
    if (!blog?.blogBodyHtml) return '';
    return DOMPurify.sanitize(blog.blogBodyHtml, {
      ADD_ATTR: ['target', 'rel'],
    });
  }, [blog?.blogBodyHtml]);

  const copyValue = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const downloadHtmlPackage = () => {
    if (!blog) return;
    const sections: string[] = [];
    if (blog.blogTitle) {
      sections.push(`<!-- Blog Title -->\n<!-- ${blog.blogTitle} -->`);
    }
    sections.push(`<!-- Excerpt (${blog.wordpressExcerpt.length} chars) -->`);
    sections.push(`<!-- ${blog.wordpressExcerpt} -->\n`);
    sections.push(blog.blogBodyHtml);
    sections.push(`\n<!-- Social Media Post (${blog.socialMediaPost.length} chars) -->`);
    sections.push(`<!-- ${blog.socialMediaPost} -->`);
    if (blog.hashtags && blog.hashtags.length > 0) {
      sections.push(`<!-- Hashtags: ${blog.hashtags.join(' ')} -->`);
    }
    if (blog.verification) {
      sections.push(`<!-- Verification: ${blog.verification} -->`);
    }

    const blob = new Blob([sections.join('\n')], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `blog-${blog.category}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isGenerating) {
    return (
      <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-8">
        <div className="h-7 w-3/4 animate-pulse rounded bg-slate-200" />
        <div className="h-16 w-full animate-pulse rounded bg-slate-100" />
        <div className="h-5 w-1/2 animate-pulse rounded bg-slate-200" />
        <div className="h-40 w-full animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  if (!blog) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-8 py-14 text-center">
        <PenLine className="mx-auto h-9 w-9 text-slate-400" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">No blog article generated yet</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
          Upload source material, select a category rule profile in the sidebar, check &quot;Create blog
          article&quot;, and run tasks.
        </p>
        <button
          type="button"
          onClick={onOpenRules}
          className="mt-5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          <BookOpen className="h-3.5 w-3.5" />
          Inspect Category Rules
        </button>
      </div>
    );
  }

  const isTechSeo = blog.category === 'tech_seo';
  const socialCap = isTechSeo ? 160 : 400;
  const linkedCount = (blog.relatedArticles || []).filter((a) => a.linkedInArticle).length;

  const activePublishSync = publishSync || blog.publishSync || null;
  const legacyWpSync = !activePublishSync ? (wpSync || blog.wordpressSync || null) : null;
  const effectiveDryRun = dryRun || Boolean(activeIntegration?.dryRun);

  const handleDispatchPublish = () => {
    onPublish({
      status: postStatus,
      slug: customSlug.trim() || undefined,
      featuredImageUrl: featuredImageUrl.trim() || undefined,
      dryRun: effectiveDryRun,
      simulateError: effectiveDryRun ? simulateError : 'none',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Generated Blog Article</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Category: {blog.categoryLabel} · Rule source:{' '}
            <span className="font-mono text-slate-700">{blog.ruleFile}</span>
            {blog.sahafiunSearchPerformed && (
              <>
                {' '}
                ·{' '}
                <span className="tabular-nums">
                  {linkedCount} related article{linkedCount === 1 ? '' : 's'} linked
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <BookOpen className="h-3.5 w-3.5" />
            View Rules
          </button>

          <div className="flex items-center rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'preview'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview
            </button>
            <button
              type="button"
              onClick={() => setViewMode('html')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'html'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              HTML Source
            </button>
          </div>

          <button
            type="button"
            onClick={downloadHtmlPackage}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export HTML
          </button>
        </div>
      </div>

      {/* Multi-Platform Publishing Control Bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Globe className="h-4 w-4 text-blue-700 shrink-0" />
            <select
              aria-label="Target publishing platform"
              value={activePlatform}
              onChange={(e) => onChangePlatform(e.target.value as PublishingPlatform)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            >
              {PLATFORM_LIST.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortLabel} {integrations[p.id] ? '✓' : '(Not configured)'}
                </option>
              ))}
            </select>

            <select
              aria-label="Target publish status"
              value={postStatus}
              onChange={(e) =>
                setPostStatus(e.target.value === 'published' ? 'published' : 'draft')
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            >
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </select>

            <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={effectiveDryRun}
                onChange={(e) => onToggleDryRun(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
              />
              <FlaskConical className="h-3.5 w-3.5 text-blue-700" />
              <span>Dry Run</span>
            </label>

            <button
              type="button"
              onClick={() => setShowPublishOptions((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Slug / Image</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onPreviewPayload({
                  status: postStatus,
                  slug: customSlug.trim() || undefined,
                  featuredImageUrl: featuredImageUrl.trim() || undefined,
                })
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <FlaskConical className="h-3.5 w-3.5 text-slate-600" />
              Preview Payload
            </button>

            <button
              type="button"
              onClick={onOpenPublishSettings}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              {activeIntegration ? 'Configure' : `Connect ${activePlatformInfo.shortLabel}`}
            </button>

            {activeIntegration ? (
              <button
                type="button"
                onClick={handleDispatchPublish}
                disabled={isPublishing}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                {isPublishing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {isPublishing
                  ? effectiveDryRun
                    ? 'Simulating (800ms)...'
                    : `Sending to ${activePlatformInfo.shortLabel}...`
                  : effectiveDryRun
                    ? `Simulate ${postStatus === 'published' ? 'Publish' : 'Draft'} (${activePlatformInfo.shortLabel})`
                    : `${postStatus === 'published' ? 'Publish' : 'Push Draft'} to ${activePlatformInfo.shortLabel}`}
              </button>
            ) : effectiveDryRun ? (
              <button
                type="button"
                onClick={onOpenPublishSettings}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
              >
                Set Up {activePlatformInfo.shortLabel} Sandbox
              </button>
            ) : null}
          </div>
        </div>

        {showPublishOptions && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="pub-custom-slug" className="block text-[11px] font-medium text-slate-700">
                Custom Slug (optional, auto-generated from title if blank)
              </label>
              <input
                id="pub-custom-slug"
                type="text"
                value={customSlug}
                onChange={(e) => setCustomSlug(e.target.value)}
                placeholder="my-editorial-article-slug"
                className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="pub-featured-img" className="block text-[11px] font-medium text-slate-700">
                Featured Image URL (optional HTTPS URL)
              </label>
              <input
                id="pub-featured-img"
                type="url"
                value={featuredImageUrl}
                onChange={(e) => setFeaturedImageUrl(e.target.value)}
                placeholder="https://cdn.example.com/cover-image.jpg"
                className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        )}
      </section>

      {/* Unified Multi-Platform Publish Status Banner */}
      {activePublishSync && (
        <div
          className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            activePublishSync.warning || activePublishSync.dryRun
              ? 'border-amber-200 bg-amber-50/70 text-amber-950'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
          }`}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              {activePublishSync.warning || activePublishSync.dryRun ? (
                <FlaskConical className="h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              )}
              <span>
                {PLATFORM_INFO[activePublishSync.platform]?.shortLabel || activePublishSync.platform}{' '}
                {activePublishSync.dryRun ? 'Dry-Run' : 'Live'}{' '}
                {activePublishSync.status === 'published' ? 'Published' : 'Draft'}{' '}
                <span className="font-mono tabular-nums">#{activePublishSync.postId}</span>
                {activePublishSync.siteUrl
                  ? ` on ${activePublishSync.siteUrl.replace(/^https?:\/\//, '')}`
                  : ''}
              </span>
              {typeof activePublishSync.tagCount === 'number' && activePublishSync.tagCount > 0 && (
                <span className="text-slate-600 font-normal">
                  · {activePublishSync.tagCount} tag{activePublishSync.tagCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            {activePublishSync.warning && (
              <p className="text-[11px] leading-relaxed text-amber-900">{activePublishSync.warning}</p>
            )}
          </div>

          {/^https?:\/\//i.test(activePublishSync.editUrl || activePublishSync.externalUrl) && (
            <a
              href={activePublishSync.editUrl || activePublishSync.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              <span>
                {activePublishSync.dryRun
                  ? 'Sample URL'
                  : `Open in ${PLATFORM_INFO[activePublishSync.platform]?.shortLabel || 'Platform'}`}
              </span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Legacy WordPress Draft Sync Status (for previously saved WordPress-only records) */}
      {legacyWpSync && (
        <div
          className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            legacyWpSync.warning
              ? 'border-amber-200 bg-amber-50/70 text-amber-950'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
          }`}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              {legacyWpSync.warning ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              )}
              <span>
                WordPress Draft <span className="font-mono tabular-nums">#{legacyWpSync.postId}</span> created on{' '}
                <span className="font-mono">{legacyWpSync.siteUrl.replace(/^https?:\/\//, '')}</span>
              </span>
              <span className="text-slate-600 font-normal">
                · Category: Uncategorized
                {typeof legacyWpSync.tagCount === 'number' && legacyWpSync.tagCount > 0
                  ? ` · ${legacyWpSync.tagCount} tag${legacyWpSync.tagCount === 1 ? '' : 's'} attached`
                  : ''}
                {legacyWpSync.metaApplied ? ' · Social meta saved' : ''}
              </span>
            </div>
            {legacyWpSync.warning && (
              <p className="text-[11px] leading-relaxed text-amber-900">{legacyWpSync.warning}</p>
            )}
          </div>

          <a
            href={/^https?:\/\//i.test(legacyWpSync.editUrl) ? legacyWpSync.editUrl : '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
          >
            <span>Open in WP Editor</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {/* Collapsible API Request Inspector */}
      {(inspection || effectiveDryRun) && (
        <ApiInspectorDrawer
          inspection={inspection}
          simulateError={simulateError}
          onChangeSimulateError={onChangeSimulateError}
          onRunDryRunSimulation={
            activeIntegration
              ? () =>
                  onPublish({
                    status: postStatus,
                    slug: customSlug.trim() || undefined,
                    featuredImageUrl: featuredImageUrl.trim() || undefined,
                    dryRun: true,
                    simulateError,
                  })
              : undefined
          }
          isSimulating={isPublishing}
          defaultOpen={Boolean(inspection && inspection.responseStatus >= 400)}
        />
      )}

      {/* Blog Title (for Food / Islamic / Lifestyle) */}
      {blog.blogTitle && (
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">1. Blog Title (Plain Text)</span>
            <button
              type="button"
              onClick={() => copyValue('title', blog.blogTitle || '')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              {copiedKey === 'title' ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedKey === 'title' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-2 font-display text-xl font-bold text-slate-900">{blog.blogTitle}</p>
        </div>
      )}

      {/* Excerpt */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500">
            {isTechSeo ? '1. Excerpt / Summary' : '2. Excerpt / Summary'} ·{' '}
            <span className="font-mono tabular-nums text-slate-700">
              {blog.wordpressExcerpt.length} chars (target 140–160)
            </span>
          </span>
          <button
            type="button"
            onClick={() => copyValue('excerpt', blog.wordpressExcerpt)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {copiedKey === 'excerpt' ? (
              <Check className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedKey === 'excerpt' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-800">{blog.wordpressExcerpt}</p>
      </div>

      {/* Main Blog Body */}
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <span className="text-xs font-semibold text-slate-500">
            {isTechSeo ? '2. Main Blog Body (Clean HTML)' : '3. Blog Body (Clean HTML)'}
          </span>
          <button
            type="button"
            onClick={() => copyValue('body', blog.blogBodyHtml)}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
          >
            {copiedKey === 'body' ? (
              <Check className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedKey === 'body' ? 'Copied HTML' : 'Copy HTML Body'}
          </button>
        </div>

        {viewMode === 'preview' ? (
          <div
            className="editorial-prose max-w-none"
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        ) : (
          <pre className="max-h-[520px] overflow-auto rounded-md border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
            {blog.blogBodyHtml}
          </pre>
        )}
      </div>

      {/* Social Media Post & Hashtags / Verification */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              {isTechSeo ? '3. Social Media Post' : '4. Social Media Post'} ·{' '}
              <span className="font-mono tabular-nums text-slate-700">
                {blog.socialMediaPost.length} / {socialCap} chars
              </span>
            </span>
            <button
              type="button"
              onClick={() => copyValue('social', blog.socialMediaPost)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              {copiedKey === 'social' ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedKey === 'social' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-800">{blog.socialMediaPost}</p>
        </div>

        {isTechSeo && blog.hashtags && (
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">4. Hashtags (3 Required)</span>
              <button
                type="button"
                onClick={() => copyValue('hashtags', blog.hashtags?.join(' ') || '')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {copiedKey === 'hashtags' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'hashtags' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-2.5 font-mono text-sm text-slate-800">{blog.hashtags.join('   ')}</p>
          </div>
        )}

        {!isTechSeo && blog.verification && (
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500">
                5. Verification &amp; Source Grounding Audit
              </span>
              <button
                type="button"
                onClick={() => copyValue('verification', blog.verification || '')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {copiedKey === 'verification' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'verification' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{blog.verification}</p>
          </div>
        )}
      </div>

      {/* Related Articles Cross-Link Panel */}
      {blog.sahafiunSearchPerformed && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-slate-500" />
              <h3 className="text-xs font-semibold text-slate-900">
                Related Articles Cross-Link Search
              </h3>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {linkedCount} hyperlinked in body · {(blog.relatedArticles || []).length} checked
              {typeof blog.localIndexCount === 'number' && blog.localIndexCount > 0
                ? ` · ${blog.localIndexCount} indexed (${blog.crossLinkSourceLabel || 'source index'})`
                : ''}
              {blog.checkedLiveSites && blog.checkedLiveSites.length > 0
                ? ` · Live: ${blog.checkedLiveSites.join(', ')}`
                : blog.usedLiveSiteFallback
                  ? ' · Live site checked'
                  : ''}
            </span>
          </div>

          {!blog.relatedArticles || blog.relatedArticles.length === 0 ? (
            <p className="text-xs text-slate-500">
              Searched the selected cross-link sources; no closely matching articles were found for
              this source material.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {blog.relatedArticles.map((article) => (
                <li
                  key={article.url}
                  className="flex flex-wrap items-start justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={article.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        <span>{article.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      {article.category && (
                        <span className="text-[11px] text-slate-500">· {article.category}</span>
                      )}
                      {article.source && (
                        <span className="text-[11px] text-slate-400">
                          ·{' '}
                          {article.source === 'local-index'
                            ? blog.crossLinkSourceLabel || 'Source index'
                            : article.siteHost
                              ? `Live: ${article.siteHost}`
                              : 'Live site'}
                        </span>
                      )}
                    </div>
                    <p className="truncate font-mono text-[11px] text-slate-500">{article.url}</p>
                  </div>

                  <span
                    className={`shrink-0 text-[11px] font-medium ${
                      article.linkedInArticle ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {article.linkedInArticle ? 'Hyperlinked in article' : 'Related candidate'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
