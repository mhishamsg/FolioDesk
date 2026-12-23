import crypto from 'crypto';
import type {
  ApiRequestInspection,
  GeneratedBlog,
  PublishingIntegrationRecord,
  PublishingPlatform,
  PublishingPlatformConfig,
  PublishPayload,
  PublishPostStatus,
  PublishSyncMeta,
} from '../../src/types.ts';
import { UnsafeUrlError, validatePublicHttpsUrl } from '../urlSafety.ts';

export class PublishingError extends Error {
  status: number;
  responseBody?: unknown;
  inspection?: ApiRequestInspection;

  constructor(
    message: string,
    status = 400,
    options?: { responseBody?: unknown; inspection?: ApiRequestInspection }
  ) {
    super(message);
    this.status = status;
    this.responseBody = options?.responseBody;
    this.inspection = options?.inspection;
  }
}

export interface PublisherPreparedRequest {
  method: 'POST';
  endpoint: string;
  headers: Record<string, string>;
  maskedHeaders: Record<string, string>;
  payload: unknown;
}

export interface PublisherConnectionInput {
  platform: PublishingPlatform;
  siteUrl?: string;
  accountLabel?: string;
  secret: string;
  config?: PublishingPlatformConfig;
  dryRun?: boolean;
}

export interface PublisherExecutionContext {
  platform: PublishingPlatform;
  siteUrl: string;
  siteHost: string;
  accountLabel: string;
  secret: string;
  config?: PublishingPlatformConfig;
  integration?: Partial<PublishingIntegrationRecord>;
}

export interface PublishResultWithInspection {
  sync: PublishSyncMeta;
  inspection: ApiRequestInspection;
}

export interface BlogPublisher {
  readonly platform: PublishingPlatform;
  normalizeConnection(
    input: PublisherConnectionInput
  ): Promise<{ siteUrl: string; siteHost: string; accountLabel: string; config?: PublishingPlatformConfig }>;
  verifyConnection(
    ctx: PublisherExecutionContext
  ): Promise<{ accountLabel: string; siteUrl: string; siteHost: string }>;
  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest;
  publish(
    ctx: PublisherExecutionContext,
    payload: PublishPayload,
    blog?: GeneratedBlog
  ): Promise<PublishResultWithInspection>;
}

export function maskSecretValue(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '••••';

  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx > 0 && spaceIdx < 16) {
    const scheme = trimmed.slice(0, spaceIdx);
    const token = trimmed.slice(spaceIdx + 1).trim();
    if (token.length <= 8) return `${scheme} ••••••••`;
    return `${scheme} ${token.slice(0, 4)}••••${token.slice(-4)}`;
  }

  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function maskRequestHeaders(headers: Record<string, string>): Record<string, string> {
  const masked: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (
      lower === 'authorization' ||
      lower === 'x-shopify-access-token' ||
      lower === 'x-api-key'
    ) {
      masked[k] = maskSecretValue(v);
    } else {
      masked[k] = v;
    }
  }
  return masked;
}

export function slugifyTitle(input: string): string {
  const cleaned = (input || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');

  let out = '';
  let lastDash = false;
  for (let i = 0; i < cleaned.length; i++) {
    const code = cleaned.charCodeAt(i);
    const isAlphaNum =
      (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
    if (isAlphaNum) {
      out += cleaned[i];
      lastDash = false;
    } else if (!lastDash && out.length > 0) {
      out += '-';
      lastDash = true;
    }
    if (out.length >= 90) break;
  }
  while (out.endsWith('-')) {
    out = out.slice(0, -1);
  }
  return out || `post-${crypto.randomBytes(3).toString('hex')}`;
}

function decodeHtmlEntities(text: string): string {
  const map: Record<string, string> = {
    '&nbsp;': ' ',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&amp;': '&',
  };
  return (text || '').replace(/&nbsp;|&lt;|&gt;|&quot;|&#39;|&amp;/gi, (m) => map[m.toLowerCase()] ?? m);
}

function stripTagsLinear(raw: string): string {
  if (typeof raw !== 'string') return '';
  const MAX_LEN = 200_000;
  const limit = Math.min(raw.length, MAX_LEN);
  let out = '';
  let inTag = false;
  for (let i = 0; i < limit; i++) {
    const ch = raw[i];
    if (ch === '<') {
      inTag = true;
    } else if (ch === '>') {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return decodeHtmlEntities(out);
}

/**
 * Deterministic, ReDoS-safe HTML-to-Markdown converter using single-pass tag scanning.
 */
export function htmlToMarkdown(rawHtml: string): string {
  const src = (rawHtml || '').trim();
  if (!src) return '';

  let md = '';
  let i = 0;
  let linkHref = '';
  let inCode = false;

  while (i < src.length) {
    if (src[i] === '<') {
      const closeIdx = src.indexOf('>', i + 1);
      if (closeIdx === -1) {
        md += decodeHtmlEntities(src.slice(i));
        break;
      }

      const tagInner = src.slice(i + 1, closeIdx).trim();
      const lower = tagInner.toLowerCase();

      if (lower.startsWith('h1')) md += '\n\n# ';
      else if (lower === '/h1') md += '\n\n';
      else if (lower.startsWith('h2')) md += '\n\n## ';
      else if (lower === '/h2') md += '\n\n';
      else if (lower.startsWith('h3')) md += '\n\n### ';
      else if (lower === '/h3') md += '\n\n';
      else if (lower.startsWith('h4')) md += '\n\n#### ';
      else if (lower === '/h4') md += '\n\n';
      else if (lower === 'p' || lower.startsWith('p ')) md += '\n\n';
      else if (lower === '/p') md += '\n\n';
      else if (lower === 'br' || lower === 'br/' || lower === 'br /') md += '\n';
      else if (lower === 'strong' || lower === 'b' || lower === '/strong' || lower === '/b') md += '**';
      else if (lower === 'em' || lower === 'i' || lower === '/em' || lower === '/i') md += '*';
      else if (lower === 'code') {
        md += '`';
        inCode = true;
      } else if (lower === '/code') {
        md += '`';
        inCode = false;
      } else if (lower.startsWith('pre')) md += '\n\n```\n';
      else if (lower === '/pre') md += '\n```\n\n';
      else if (lower.startsWith('blockquote')) md += '\n\n> ';
      else if (lower === '/blockquote') md += '\n\n';
      else if (lower === 'li' || lower.startsWith('li ')) md += '\n- ';
      else if (lower === '/li') md += '';
      else if (lower === '/ul' || lower === '/ol') md += '\n\n';
      else if (lower.startsWith('a ')) {
        const hrefDouble = tagInner.match(/href="([^"]+)"/i);
        const hrefSingle = tagInner.match(/href='([^']+)'/i);
        linkHref = (hrefDouble?.[1] || hrefSingle?.[1] || '').trim();
        md += '[';
      } else if (lower === '/a') {
        md += `](${linkHref || '#'})`;
        linkHref = '';
      } else if (lower.startsWith('img ')) {
        const srcDouble = tagInner.match(/src="([^"]+)"/i);
        const srcSingle = tagInner.match(/src='([^']+)'/i);
        const altDouble = tagInner.match(/alt="([^"]*)"/i);
        const imgUrl = (srcDouble?.[1] || srcSingle?.[1] || '').trim();
        const altText = (altDouble?.[1] || 'image').trim();
        if (imgUrl) md += `\n![${altText}](${imgUrl})\n`;
      }

      i = closeIdx + 1;
      continue;
    }

    const nextTag = src.indexOf('<', i);
    const textChunk = nextTag === -1 ? src.slice(i) : src.slice(i, nextTag);
    const normalized = inCode
      ? decodeHtmlEntities(textChunk)
      : decodeHtmlEntities(textChunk.replace(/\s+/g, ' '));
    md += normalized;
    if (nextTag === -1) break;
    i = nextTag;
  }

  return md
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function findFirstH1Span(
  rawHtml: string
): { start: number; end: number; openEnd: number; closeStart: number } | null {
  const lower = rawHtml.toLowerCase();
  const openStart = lower.indexOf('<h1');
  if (openStart === -1) return null;

  const openEnd = rawHtml.indexOf('>', openStart + 3);
  if (openEnd === -1) return null;

  const closeTagStart = lower.indexOf('</h1>', openEnd + 1);
  if (closeTagStart === -1) return null;

  return {
    start: openStart,
    end: closeTagStart + 5,
    openEnd,
    closeStart: closeTagStart,
  };
}

export function extractFirstH1Text(rawHtml: string): string | null {
  const span = findFirstH1Span(rawHtml);
  if (!span) return null;
  const inner = rawHtml.slice(span.openEnd + 1, span.closeStart);
  return stripTagsLinear(inner).replace(/\s+/g, ' ').trim();
}

export function extractTitleAndBodyFromBlog(blog: GeneratedBlog): {
  title: string;
  htmlContent: string;
} {
  const rawHtml = (blog.blogBodyHtml || '').trim();
  if (blog.blogTitle && blog.blogTitle.trim().length > 0) {
    return {
      title: blog.blogTitle.trim(),
      htmlContent: rawHtml,
    };
  }

  const h1Span = findFirstH1Span(rawHtml);
  const extractedTitle = extractFirstH1Text(rawHtml);
  if (h1Span && extractedTitle !== null) {
    const bodyWithoutH1 = `${rawHtml.slice(0, h1Span.start)}${rawHtml.slice(h1Span.end)}`.trim();
    return {
      title: extractedTitle || `${blog.categoryLabel} Article`,
      htmlContent: bodyWithoutH1 || rawHtml,
    };
  }

  return {
    title: `${blog.categoryLabel || 'Editorial'} Draft`,
    htmlContent: rawHtml,
  };
}

export function cleanTagList(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(
    new Set(
      tags
        .map((t) => String(t || '').replace(/^#+/, '').trim())
        .filter((t) => t.length >= 2 && t.length <= 64)
    )
  ).slice(0, 8);
}

export function normalizeBlogToPublishPayload(
  blog: GeneratedBlog,
  overrides?: {
    status?: PublishPostStatus;
    slug?: string;
    featuredImageUrl?: string;
    markdownContent?: string;
  }
): PublishPayload {
  const { title, htmlContent } = extractTitleAndBodyFromBlog(blog);
  const status: PublishPostStatus =
    overrides?.status === 'published' ? 'published' : 'draft';
  const slug = overrides?.slug?.trim()
    ? slugifyTitle(overrides.slug.trim())
    : slugifyTitle(title);
  const markdownContent = overrides?.markdownContent?.trim()
    ? overrides.markdownContent.trim()
    : htmlToMarkdown(htmlContent);
  const featuredImageUrl = overrides?.featuredImageUrl?.trim() || undefined;
  const tags = cleanTagList(blog.hashtags);

  return {
    title,
    htmlContent,
    markdownContent,
    excerpt: (blog.wordpressExcerpt || '').trim(),
    slug,
    tags,
    featuredImageUrl,
    status,
  };
}

export async function safeVerifiedExternalFetch(
  targetUrl: string,
  expectedOrigin: string,
  init: RequestInit,
  label = 'External API'
): Promise<globalThis.Response> {
  let allowedOrigin = expectedOrigin;
  let currentUrl = targetUrl;

  for (let hop = 0; hop < 3; hop++) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== 'https:' || parsed.origin !== allowedOrigin) {
      throw new PublishingError(`Invalid ${label} endpoint origin.`, 400);
    }

    const relativePath = `${parsed.pathname}${parsed.search}`;
    if (!relativePath.startsWith('/') || relativePath.startsWith('//')) {
      throw new PublishingError(`Invalid ${label} endpoint path.`, 400);
    }

    const safeUrl = new URL(relativePath, allowedOrigin);
    if (safeUrl.protocol !== 'https:' || safeUrl.origin !== allowedOrigin) {
      throw new PublishingError(`Invalid ${label} endpoint.`, 400);
    }

    const resp = await fetch(safeUrl.toString(), {
      ...init,
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(10000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new PublishingError(`${label} returned an incomplete redirect response.`, 502);
      }
      const nextUrl = new URL(location, safeUrl);
      const cleanHost = (h: string) => h.toLowerCase().replace(/^www\./, '');
      const origHost = new URL(allowedOrigin).hostname;
      if (nextUrl.protocol !== 'https:' || cleanHost(nextUrl.hostname) !== cleanHost(origHost)) {
        throw new PublishingError(`${label} redirected to an untrusted external host.`, 400);
      }
      try {
        const revalidated = await validatePublicHttpsUrl(nextUrl.origin, label);
        allowedOrigin = revalidated.origin;
      } catch (err) {
        if (err instanceof UnsafeUrlError) {
          throw new PublishingError(err.message, err.status);
        }
        throw err;
      }
      currentUrl = nextUrl.toString();
      continue;
    }

    return resp;
  }

  throw new PublishingError(`${label} returned too many redirects.`, 502);
}
