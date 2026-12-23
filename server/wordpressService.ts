import crypto from 'crypto';
import type { GeneratedBlog, PublishPostStatus, WordPressSyncMeta } from '../src/types.ts';
import { UnsafeUrlError, validatePublicHttpsUrl } from './urlSafety.ts';
import { getPublishingVaultKey } from './publishers/vault.ts';
import { PublishingError, safeVerifiedExternalFetch } from './publishers/types.ts';

function getVaultKey(requestedVersion?: string): {
  key: Buffer;
  keyVersion: 'v1-env' | 'v1-session';
  usesPersistentSecret: boolean;
} {
  try {
    return getPublishingVaultKey(requestedVersion);
  } catch (err) {
    throw new WordPressError(
      err instanceof Error ? err.message : 'Unable to initialize credential vault.',
      409
    );
  }
}

export class WordPressError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function validateAndNormalizeWpSiteUrl(rawUrl: string): Promise<{
  siteUrl: string;
  siteHost: string;
}> {
  try {
    const validated = await validatePublicHttpsUrl(rawUrl, 'WordPress Site URL');
    const cleanPath = validated.pathname.replace(/\/wp-json(?:\/wp\/v2)?$/i, '');
    const siteUrl = `${validated.origin}${cleanPath}`.slice(0, 256);
    return { siteUrl, siteHost: validated.host };
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new WordPressError(err.message, err.status);
    }
    throw err;
  }
}

function getOptionalEnvWordPressUrl(): URL | null {
  const raw = (process.env.WORDPRESS_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new WordPressError('Configured WORDPRESS_URL must be an HTTPS URL without embedded credentials.', 500);
    }
    return parsed;
  } catch (err) {
    if (err instanceof WordPressError) throw err;
    throw new WordPressError('Configured WORDPRESS_URL is not a valid URL.', 500);
  }
}

async function safeWordPressFetch(
  targetUrl: string,
  expectedSiteUrl: string,
  init: RequestInit
): Promise<globalThis.Response> {
  const envAllowedUrl = getOptionalEnvWordPressUrl();
  const verifiedSite = await validateAndNormalizeWpSiteUrl(expectedSiteUrl);
  const verifiedOrigin = new URL(verifiedSite.siteUrl).origin;

  if (envAllowedUrl) {
    if (verifiedOrigin !== envAllowedUrl.origin) {
      throw new WordPressError('WordPress endpoint is outside the allowed site origin.', 400);
    }

    const allowedUrl = new URL(envAllowedUrl.toString());
    let currentUrl = targetUrl;

    for (let hop = 0; hop < 3; hop++) {
      const candidate = new URL(currentUrl);
      const relativePath = `${candidate.pathname}${candidate.search}`;
      if (
        candidate.protocol !== 'https:' ||
        candidate.origin !== allowedUrl.origin ||
        (candidate.port !== '' && candidate.port !== '443') ||
        candidate.username ||
        candidate.password ||
        !relativePath.startsWith('/') ||
        relativePath.startsWith('//') ||
        !candidate.pathname.includes('/wp-json/wp/v2/')
      ) {
        throw new WordPressError('Invalid WordPress endpoint.', 400);
      }

      // Re-verify target host & resolved DNS IPs right before fetch to reject private/loopback/link-local hosts
      await validatePublicHttpsUrl(allowedUrl.origin, 'WordPress endpoint');

      const endpoint = new URL(allowedUrl.toString());
      endpoint.pathname = candidate.pathname;
      endpoint.search = candidate.search;

      const resp = await fetch(endpoint.toString(), {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) {
          throw new WordPressError('WordPress returned an incomplete redirect response.', 502);
        }
        const nextUrl = new URL(location, endpoint);
        if (nextUrl.protocol !== 'https:' || nextUrl.origin !== allowedUrl.origin) {
          throw new WordPressError('WordPress redirected to an untrusted external host.', 400);
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      return resp;
    }

    throw new WordPressError('WordPress site returned too many redirects.', 502);
  }

  // Multi-tenant per-user WordPress mode (when WORDPRESS_URL env is unset):
  // Validate path, credentials, and public HTTPS origin, then dispatch via shared SSRF-safe fetcher.
  const candidate = new URL(targetUrl);
  const relativePath = `${candidate.pathname}${candidate.search}`;
  if (
    candidate.protocol !== 'https:' ||
    candidate.origin !== verifiedOrigin ||
    (candidate.port !== '' && candidate.port !== '443') ||
    candidate.username ||
    candidate.password ||
    !relativePath.startsWith('/') ||
    relativePath.startsWith('//') ||
    !candidate.pathname.includes('/wp-json/wp/v2/')
  ) {
    throw new WordPressError('Invalid WordPress endpoint.', 400);
  }

  const endpoint = new URL(verifiedOrigin);
  endpoint.pathname = candidate.pathname;
  endpoint.search = candidate.search;

  try {
    return await safeVerifiedExternalFetch(
      endpoint.toString(),
      verifiedOrigin,
      {
        ...init,
        signal: AbortSignal.timeout(8000),
      },
      'WordPress REST API'
    );
  } catch (err) {
    if (err instanceof PublishingError) {
      throw new WordPressError(err.message, err.status);
    }
    throw err;
  }
}

export interface EncryptedCredentialEnvelope {
  siteUrl: string;
  siteHost: string;
  wpUsername: string;
  encryptedPassword: string;
  iv: string;
  authTag: string;
  keyVersion: 'v1-env' | 'v1-session';
  usesPersistentSecret: boolean;
}

export function encryptApplicationPassword(params: {
  userId: string;
  siteUrl: string;
  siteHost: string;
  wpUsername: string;
  applicationPassword: string;
}): EncryptedCredentialEnvelope {
  const { key, keyVersion, usesPersistentSecret } = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${params.userId}:${params.siteHost}:wordpress-v1`, 'utf8'));

  const encrypted = Buffer.concat([
    cipher.update(params.applicationPassword, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    siteUrl: params.siteUrl,
    siteHost: params.siteHost,
    wpUsername: params.wpUsername,
    encryptedPassword: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion,
    usesPersistentSecret,
  };
}

export function decryptApplicationPassword(params: {
  userId: string;
  siteHost: string;
  encryptedPassword: string;
  iv: string;
  authTag: string;
  keyVersion: string;
}): string {
  const { key } = getVaultKey(params.keyVersion);
  try {
    const iv = Buffer.from(params.iv, 'base64');
    const authTag = Buffer.from(params.authTag, 'base64');
    const ciphertext = Buffer.from(params.encryptedPassword, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`${params.userId}:${params.siteHost}:wordpress-v1`, 'utf8'));
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    if (!plaintext) {
      throw new Error('Empty plaintext');
    }
    return plaintext;
  } catch (err) {
    if (err instanceof WordPressError) throw err;
    throw new WordPressError(
      'Unable to decrypt your saved WordPress Application Password. Please re-enter it in WordPress Settings.',
      409
    );
  }
}

function buildBasicAuthHeader(username: string, applicationPassword: string): string {
  const encoded = Buffer.from(`${username}:${applicationPassword}`, 'utf8').toString('base64');
  return `Basic ${encoded}`;
}

export async function verifyWordPressConnection(params: {
  siteUrl: string;
  wpUsername: string;
  applicationPassword: string;
}): Promise<{ wpDisplayName: string; wpUserId: number }> {
  const endpoint = `${params.siteUrl}/wp-json/wp/v2/users/me?context=edit`;
  const resp = await safeWordPressFetch(endpoint, params.siteUrl, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: buildBasicAuthHeader(params.wpUsername, params.applicationPassword),
      'User-Agent': 'FolioDesk/1.0',
    },
  });

  if (resp.status === 401 || resp.status === 403) {
    throw new WordPressError(
      'WordPress rejected the username or Application Password. Check your credentials and ensure your host passes the Authorization header to WordPress.',
      401
    );
  }

  if (!resp.ok) {
    throw new WordPressError(
      `WordPress REST API returned HTTP ${resp.status}. Ensure the WordPress REST API (/wp-json/) is enabled.`,
      502
    );
  }

  let data: { id?: number; name?: string; slug?: string };
  try {
    data = (await resp.json()) as { id?: number; name?: string; slug?: string };
  } catch {
    throw new WordPressError(
      'WordPress did not return valid JSON from /wp-json/wp/v2/users/me.',
      502
    );
  }

  if (typeof data.id !== 'number') {
    throw new WordPressError('Unexpected user payload returned by WordPress REST API.', 502);
  }

  return {
    wpDisplayName: String(data.name || data.slug || params.wpUsername),
    wpUserId: data.id,
  };
}

function findFirstH1Span(
  rawHtml: string
): { start: number; end: number; openEnd: number; closeStart: number } | null {
  const lower = rawHtml.toLowerCase();
  const openStart = lower.indexOf('<h1');
  if (openStart === -1) return null;

  const openEnd = rawHtml.indexOf('>', openStart + 3);
  if (openEnd === -1) return null;

  // Guard against malformed attributes like <h1 /attr> being treated as self-closing
  const closeTagStart = lower.indexOf('</h1>', openEnd + 1);
  if (closeTagStart === -1) return null;

  return {
    start: openStart,
    end: closeTagStart + 5,
    openEnd,
    closeStart: closeTagStart,
  };
}

function extractFirstH1Text(rawHtml: string): string | null {
  const span = findFirstH1Span(rawHtml);
  if (!span) return null;

  const inner = rawHtml.slice(span.openEnd + 1, span.closeStart);

  // Strip HTML tags in a single linear pass (no regex backtracking)
  let plain = '';
  let inTag = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '<') {
      inTag = true;
      plain += ' ';
    } else if (ch === '>') {
      inTag = false;
    } else if (!inTag) {
      plain += ch;
    }
  }

  return plain.replace(/\s+/g, ' ').trim();
}

function extractTitleAndBodyForWordPress(blog: GeneratedBlog): {
  title: string;
  contentHtml: string;
} {
  const rawHtml = (blog.blogBodyHtml || '').trim();
  if (blog.blogTitle && blog.blogTitle.trim().length > 0) {
    return {
      title: blog.blogTitle.trim(),
      contentHtml: rawHtml,
    };
  }

  const h1Span = findFirstH1Span(rawHtml);
  const extractedTitle = extractFirstH1Text(rawHtml);
  if (h1Span && extractedTitle !== null) {
    const bodyWithoutH1 = `${rawHtml.slice(0, h1Span.start)}${rawHtml.slice(h1Span.end)}`.trim();

    return {
      title: extractedTitle || `${blog.categoryLabel} Article`,
      contentHtml: bodyWithoutH1 || rawHtml,
    };
  }

  return {
    title: `${blog.categoryLabel || 'Editorial'} Draft`,
    contentHtml: rawHtml,
  };
}

async function resolveWordPressTagIds(params: {
  siteUrl: string;
  authHeader: string;
  hashtags?: string[];
}): Promise<number[]> {
  const rawTags = Array.isArray(params.hashtags) ? params.hashtags : [];
  const cleanedNames = Array.from(
    new Set(
      rawTags
        .map((t) => String(t || '').replace(/^#+/, '').trim())
        .filter((t) => t.length >= 2 && t.length <= 64)
    )
  ).slice(0, 8);

  if (cleanedNames.length === 0) return [];

  const tagIds: number[] = [];

  for (const name of cleanedNames) {
    try {
      const searchUrl = new URL(`${params.siteUrl}/wp-json/wp/v2/tags`);
      searchUrl.searchParams.set('search', name);
      searchUrl.searchParams.set('per_page', '15');

      const searchResp = await safeWordPressFetch(searchUrl.toString(), params.siteUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: params.authHeader,
          'User-Agent': 'FolioDesk/1.0',
        },
      });

      if (searchResp.ok) {
        const existing = (await searchResp.json()) as Array<{ id?: number; name?: string; slug?: string }>;
        const targetLower = name.toLowerCase();
        const match = Array.isArray(existing)
          ? existing.find(
              (tag) =>
                (tag.name || '').toLowerCase() === targetLower ||
                (tag.slug || '').toLowerCase() === targetLower.replace(/\s+/g, '-')
            )
          : undefined;
        if (match && typeof match.id === 'number') {
          tagIds.push(match.id);
          continue;
        }
      }

      const createResp = await safeWordPressFetch(`${params.siteUrl}/wp-json/wp/v2/tags`, params.siteUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: params.authHeader,
          'User-Agent': 'FolioDesk/1.0',
        },
        body: JSON.stringify({ name }),
      });

      if (createResp.ok) {
        const created = (await createResp.json()) as { id?: number };
        if (typeof created.id === 'number') {
          tagIds.push(created.id);
        }
      } else {
        const errBody = (await createResp.json().catch(() => ({}))) as {
          code?: string;
          data?: { term_id?: number };
        };
        if (errBody.code === 'term_exists' && typeof errBody.data?.term_id === 'number') {
          tagIds.push(errBody.data.term_id);
        }
      }
    } catch {
      // Non-fatal: continue pushing the draft even if tag creation fails
    }
  }

  return Array.from(new Set(tagIds));
}

export async function pushBlogToWordPress(params: {
  siteUrl: string;
  wpUsername: string;
  applicationPassword: string;
  blog: GeneratedBlog;
  status?: PublishPostStatus;
  slug?: string;
}): Promise<WordPressSyncMeta & { targetStatus: PublishPostStatus; responseStatus: number; responseBody: unknown }> {
  const targetStatus: PublishPostStatus = params.status === 'published' ? 'published' : 'draft';
  const authHeader = buildBasicAuthHeader(params.wpUsername, params.applicationPassword);
  const { title, contentHtml } = extractTitleAndBodyForWordPress(params.blog);
  const tagIds = await resolveWordPressTagIds({
    siteUrl: params.siteUrl,
    authHeader,
    hashtags: params.blog.hashtags,
  });

  const metaFields: Record<string, string> = {
    foliodesk_social_post: (params.blog.socialMediaPost || '').slice(0, 500),
    foliodesk_category: (params.blog.categoryLabel || params.blog.category || '').slice(0, 120),
    foliodesk_rule_file: (params.blog.ruleFile || '').slice(0, 128),
  };
  if (params.blog.hashtags && params.blog.hashtags.length > 0) {
    metaFields.foliodesk_hashtags = params.blog.hashtags.join(' ').slice(0, 300);
  }
  if (params.blog.verification) {
    metaFields.foliodesk_verification = params.blog.verification.slice(0, 2000);
  }

  // Category intentionally omitted so WordPress assigns Uncategorized / site default
  const basePostPayload: Record<string, unknown> = {
    title,
    content: contentHtml,
    excerpt: params.blog.wordpressExcerpt || '',
    status: targetStatus === 'published' ? 'publish' : 'draft',
  };
  if (params.slug?.trim()) {
    basePostPayload.slug = params.slug.trim();
  }
  if (tagIds.length > 0) {
    basePostPayload.tags = tagIds;
  }

  const postsEndpoint = `${params.siteUrl}/wp-json/wp/v2/posts`;
  let metaApplied = false;
  let warning: string | undefined;

  let postResp = await safeWordPressFetch(postsEndpoint, params.siteUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authHeader,
      'User-Agent': 'FolioDesk/1.0',
    },
    body: JSON.stringify({
      ...basePostPayload,
      meta: metaFields,
    }),
  });

  // Fallback without meta if WordPress rejects unregistered custom meta parameters
  if (postResp.status === 400) {
    const errText = await postResp.text().catch(() => '');
    if (errText.toLowerCase().includes('meta')) {
      postResp = await safeWordPressFetch(postsEndpoint, params.siteUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: authHeader,
          'User-Agent': 'FolioDesk/1.0',
        },
        body: JSON.stringify(basePostPayload),
      });
      warning =
        'Draft saved to WordPress (title, excerpt, body, and tags), but custom social meta fields were skipped because foliodesk_* meta keys are not yet registered with show_in_rest on your WordPress site.';
    } else {
      throw new WordPressError(`WordPress rejected the draft payload: ${errText.slice(0, 220)}`, 400);
    }
  }

  if (postResp.status === 401 || postResp.status === 403) {
    throw new WordPressError(
      'WordPress authorization failed when creating the draft post. Ensure this WordPress user has permission to create posts.',
      403
    );
  }

  if (!postResp.ok) {
    const errText = await postResp.text().catch(() => '');
    throw new WordPressError(
      `WordPress returned HTTP ${postResp.status} while creating draft${errText ? `: ${errText.slice(0, 180)}` : '.'}`,
      502
    );
  }

  const created = (await postResp.json()) as {
    id?: number;
    link?: string;
    meta?: Record<string, unknown>;
  };

  if (typeof created.id !== 'number') {
    throw new WordPressError('WordPress did not return a valid post ID after creating the draft.', 502);
  }

  if (created.meta && typeof created.meta.foliodesk_social_post === 'string') {
    metaApplied = true;
  } else if (!warning) {
    warning =
      'Draft created in WordPress. Note: WordPress only stores custom social meta fields after registering foliodesk_* keys with show_in_rest => true (snippet available in WordPress Settings).';
  }

  return {
    postId: created.id,
    editUrl: `${params.siteUrl}/wp-admin/post.php?post=${created.id}&action=edit`,
    previewUrl: typeof created.link === 'string' ? created.link : undefined,
    siteUrl: params.siteUrl,
    status: 'draft',
    targetStatus,
    tagCount: tagIds.length,
    metaApplied,
    warning,
    syncedAtMs: Date.now(),
    responseStatus: postResp.status,
    responseBody: created,
  };
}

export async function pushBlogDraftToWordPress(params: {
  siteUrl: string;
  wpUsername: string;
  applicationPassword: string;
  blog: GeneratedBlog;
}): Promise<WordPressSyncMeta> {
  const result = await pushBlogToWordPress({ ...params, status: 'draft' });
  return {
    postId: result.postId,
    editUrl: result.editUrl,
    previewUrl: result.previewUrl,
    siteUrl: result.siteUrl,
    status: 'draft',
    tagCount: result.tagCount,
    metaApplied: result.metaApplied,
    warning: result.warning,
    syncedAtMs: result.syncedAtMs,
  };
}
