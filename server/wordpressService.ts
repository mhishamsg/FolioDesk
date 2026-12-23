import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import type { GeneratedBlog, WordPressSyncMeta } from '../src/types.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32);

function getVaultKey(requestedVersion?: string): {
  key: Buffer;
  keyVersion: 'v1-env' | 'v1-session';
  usesPersistentSecret: boolean;
} {
  const configured = (process.env.WORDPRESS_CREDENTIAL_SECRET || '').trim();
  if (configured.length >= 16) {
    if (requestedVersion === 'v1-session') {
      throw new WordPressError(
        'Your saved WordPress credentials used a temporary session key before the persistent secret was configured. Please re-enter your Application Password in WordPress Settings.',
        409
      );
    }
    return {
      key: crypto.createHash('sha256').update(configured, 'utf8').digest(),
      keyVersion: 'v1-env',
      usesPersistentSecret: true,
    };
  }

  if (requestedVersion === 'v1-env') {
    throw new WordPressError(
      'WORDPRESS_CREDENTIAL_SECRET is missing on the server, so previously encrypted WordPress credentials cannot be decrypted. Configure WORDPRESS_CREDENTIAL_SECRET in Settings > Secrets or reconnect your site.',
      409
    );
  }

  return {
    key: EPHEMERAL_SESSION_SECRET,
    keyVersion: 'v1-session',
    usesPersistentSecret: false,
  };
}

export class WordPressError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    return isBlockedIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('::ffff:')) {
      return isBlockedIpv4(normalized.slice('::ffff:'.length));
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe80:')) return true; // link-local fe80::/10
    return false;
  }
  return true;
}

export async function validateAndNormalizeWpSiteUrl(rawUrl: string): Promise<{
  siteUrl: string;
  siteHost: string;
}> {
  let candidate = (rawUrl || '').trim();
  if (!candidate) {
    throw new WordPressError('Please enter your WordPress Site URL (for example, https://example.com).', 400);
  }
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new WordPressError('Invalid WordPress Site URL format.', 400);
  }

  if (parsed.protocol !== 'https:') {
    throw new WordPressError('WordPress Site URL must use HTTPS (Application Passwords require HTTPS).', 400);
  }
  if (parsed.username || parsed.password) {
    throw new WordPressError('Do not embed credentials inside the Site URL.', 400);
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new WordPressError('Local or internal WordPress hostnames are not permitted.', 400);
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new WordPressError('Private or reserved IP addresses are not permitted.', 400);
    }
  } else {
    try {
      const addresses = await dns.lookup(host, { all: true, verbatim: true });
      if (!addresses || addresses.length === 0) {
        throw new WordPressError(`Could not resolve WordPress host "${host}".`, 400);
      }
      for (const addr of addresses) {
        if (isBlockedIp(addr.address)) {
          throw new WordPressError('WordPress host resolves to a restricted network address.', 400);
        }
      }
    } catch (err) {
      if (err instanceof WordPressError) throw err;
      throw new WordPressError(`Unable to verify DNS resolution for "${host}".`, 400);
    }
  }

  let pathname = parsed.pathname.replace(/\/+$/, '');
  pathname = pathname.replace(/\/wp-json(?:\/wp\/v2)?$/i, '');
  const siteUrl = `${parsed.origin}${pathname}`.slice(0, 256);

  return { siteUrl, siteHost: host };
}

function getAllowedWordPressOrigin(): string {
  const configured = (process.env.WORDPRESS_URL || '').trim();
  if (!configured) {
    throw new WordPressError(
      'WORDPRESS_URL is not configured on the server. Add your allowed WordPress site URL in Settings > Secrets.',
      503
    );
  }
  let parsedEnv: URL;
  try {
    parsedEnv = new URL(configured);
  } catch {
    throw new WordPressError('WORDPRESS_URL server configuration is not a valid URL.', 500);
  }
  if (parsedEnv.protocol !== 'https:') {
    throw new WordPressError('WORDPRESS_URL must use HTTPS.', 500);
  }
  return parsedEnv.origin;
}

async function safeWordPressFetch(
  targetUrl: string,
  _expectedOrigin: string,
  init: RequestInit
): Promise<globalThis.Response> {
  const allowedOrigin = getAllowedWordPressOrigin();
  // Reject private/loopback/link-local/reserved hosts before issuing outbound requests
  await validateAndNormalizeWpSiteUrl(allowedOrigin);

  let currentUrl = targetUrl;

  for (let hop = 0; hop < 3; hop++) {
    const target = new URL(currentUrl);
    const relativePath = `${target.pathname}${target.search}`;
    if (
      target.protocol !== 'https:' ||
      target.origin !== allowedOrigin ||
      !relativePath.startsWith('/') ||
      relativePath.startsWith('//') ||
      !target.pathname.includes('/wp-json/')
    ) {
      throw new WordPressError('Invalid WordPress endpoint.', 400);
    }

    const safeTarget = new URL(relativePath, allowedOrigin);
    if (safeTarget.protocol !== 'https:' || safeTarget.origin !== allowedOrigin) {
      throw new WordPressError('Invalid WordPress endpoint.', 400);
    }

    const resp = await fetch(safeTarget.toString(), {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new WordPressError('WordPress returned an incomplete redirect response.', 502);
      }
      const nextUrl = new URL(location, safeTarget);
      if (nextUrl.protocol !== 'https:' || nextUrl.origin !== allowedOrigin) {
        throw new WordPressError('WordPress redirected to an untrusted external host.', 400);
      }
      currentUrl = nextUrl.toString();
      continue;
    }

    return resp;
  }

  throw new WordPressError('WordPress site returned too many redirects.', 502);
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

export async function pushBlogDraftToWordPress(params: {
  siteUrl: string;
  wpUsername: string;
  applicationPassword: string;
  blog: GeneratedBlog;
}): Promise<WordPressSyncMeta> {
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
    status: 'draft',
  };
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
    tagCount: tagIds.length,
    metaApplied,
    warning,
    syncedAtMs: Date.now(),
  };
}
