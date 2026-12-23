import { useMemo, useState } from 'react';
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
  Globe,
  Link2,
  Loader2,
  PenLine,
  Send,
} from 'lucide-react';
import type {
  GeneratedBlog,
  WordPressIntegrationRecord,
  WordPressSyncMeta,
} from '../types.ts';

interface BlogStudioViewProps {
  blog: GeneratedBlog | null;
  isGenerating: boolean;
  wpIntegration: WordPressIntegrationRecord | null;
  wpSync: WordPressSyncMeta | null;
  isPushingWp: boolean;
  onOpenRules: () => void;
  onOpenWpSettings: () => void;
  onPushToWordPress: () => void;
}

export function BlogStudioView({
  blog,
  isGenerating,
  wpIntegration,
  wpSync,
  isPushingWp,
  onOpenRules,
  onOpenWpSettings,
  onPushToWordPress,
}: BlogStudioViewProps) {
  const [viewMode, setViewMode] = useState<'preview' | 'html'>('preview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
    sections.push(`<!-- WordPress Excerpt (${blog.wordpressExcerpt.length} chars) -->`);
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
          Upload source material, select a category rule profile in the sidebar, check "Create blog
          article", and run tasks.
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

  return (
    <div className="space-y-6">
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
              WordPress HTML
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

          {wpIntegration ? (
            <button
              type="button"
              onClick={onPushToWordPress}
              disabled={isPushingWp}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
            >
              {isPushingWp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {isPushingWp
                ? 'Pushing Draft...'
                : wpSync || blog.wordpressSync
                  ? 'Push New WP Draft'
                  : 'Push Draft to WordPress'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenWpSettings}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Globe className="h-3.5 w-3.5 text-blue-700" />
              Connect WordPress
            </button>
          )}
        </div>
      </div>

      {/* WordPress Draft Sync Status */}
      {(wpSync || blog.wordpressSync) && (() => {
        const activeSync = wpSync || blog.wordpressSync!;
        return (
          <div
            className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
              activeSync.warning
                ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
            }`}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {activeSync.warning ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <span>
                  WordPress Draft <span className="font-mono tabular-nums">#{activeSync.postId}</span> created on{' '}
                  <span className="font-mono">{activeSync.siteUrl.replace(/^https?:\/\//, '')}</span>
                </span>
                <span className="text-slate-600 font-normal">
                  · Category: Uncategorized
                  {typeof activeSync.tagCount === 'number' && activeSync.tagCount > 0
                    ? ` · ${activeSync.tagCount} tag${activeSync.tagCount === 1 ? '' : 's'} attached`
                    : ''}
                  {activeSync.metaApplied ? ' · Social meta saved' : ''}
                </span>
              </div>
              {activeSync.warning && (
                <p className="text-[11px] leading-relaxed text-amber-900">{activeSync.warning}</p>
              )}
            </div>

            <a
              href={/^https?:\/\//i.test(activeSync.editUrl) ? activeSync.editUrl : '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              <span>Open in WP Editor</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        );
      })()}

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

      {/* WordPress Excerpt */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500">
            {isTechSeo ? '1. WordPress Excerpt' : '2. WordPress Excerpt'} ·{' '}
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
            {copiedKey === 'body' ? 'Copied HTML' : 'Copy WordPress HTML'}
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
