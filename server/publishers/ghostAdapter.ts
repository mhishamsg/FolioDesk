import crypto from 'crypto';
import type { PublishPayload } from '../../src/types.ts';
import { UnsafeUrlError, validatePublicHttpsUrl } from '../urlSafety.ts';
import {
  PublishingError,
  maskRequestHeaders,
  safeVerifiedExternalFetch,
  type BlogPublisher,
  type PublisherConnectionInput,
  type PublisherExecutionContext,
  type PublisherPreparedRequest,
  type PublishResultWithInspection,
} from './types.ts';

function parseGhostAdminKey(rawKey: string, allowSampleFallback = false): {
  id: string;
  secretBuffer: Buffer;
} {
  const trimmed = (rawKey || '').trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0 || colonIdx === trimmed.length - 1) {
    if (allowSampleFallback) {
      return {
        id: 'dryrun_key_id',
        secretBuffer: crypto.scryptSync(trimmed || 'dryrun-ghost-secret', 'ghost-dryrun-salt', 32),
      };
    }
    throw new PublishingError(
      'Ghost Admin API Key must follow the "{id}:{secret}" format from Ghost Admin > Integrations.',
      400
    );
  }

  const id = trimmed.slice(0, colonIdx).trim();
  const secretHex = trimmed.slice(colonIdx + 1).trim();

  if (!/^[0-9a-fA-F]+$/.test(secretHex) || secretHex.length < 16 || secretHex.length % 2 !== 0) {
    if (allowSampleFallback) {
      return {
        id,
        secretBuffer: crypto.scryptSync(secretHex || 'dryrun-ghost-secret', 'ghost-dryrun-salt', 32),
      };
    }
    throw new PublishingError(
      'Ghost Admin API Key secret portion must be a valid hex string (copied directly from Ghost Integrations).',
      400
    );
  }

  return {
    id,
    secretBuffer: Buffer.from(secretHex, 'hex'),
  };
}

function signGhostJwt(header: string, payload: string, signingKey: Buffer): string {
  return crypto
    .createHmac('sha256', signingKey)
    .update(`${header}.${payload}`)
    .digest('base64url');
}

export function mintGhostAdminJwt(adminApiKey: string, allowSampleFallback = false): {
  token: string;
  keyId: string;
} {
  const { id, secretBuffer } = parseGhostAdminKey(adminApiKey, allowSampleFallback);
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: id }),
    'utf8'
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ iat: nowSec, exp: nowSec + 5 * 60, aud: '/admin/' }),
    'utf8'
  ).toString('base64url');
  const signature = signGhostJwt(header, payload, secretBuffer);

  return {
    token: `${header}.${payload}.${signature}`,
    keyId: id,
  };
}

async function normalizeGhostApiUrl(rawUrl: string): Promise<{ siteUrl: string; siteHost: string }> {
  try {
    const validated = await validatePublicHttpsUrl(rawUrl, 'Ghost Admin API URL');
    const cleanPath = validated.pathname.replace(/\/ghost(?:\/api\/admin)?\/?$/i, '').replace(/\/+$/, '');
    return {
      siteUrl: `${validated.origin}${cleanPath}`.slice(0, 256),
      siteHost: validated.host,
    };
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new PublishingError(err.message, err.status);
    }
    throw err;
  }
}

export const ghostAdapter: BlogPublisher = {
  platform: 'ghost',

  async normalizeConnection(input: PublisherConnectionInput) {
    const { siteUrl, siteHost } = await normalizeGhostApiUrl(String(input.siteUrl || ''));
    const parsedKey = parseGhostAdminKey(input.secret, Boolean(input.dryRun));
    return {
      siteUrl,
      siteHost,
      accountLabel: input.accountLabel?.trim() || `key:${parsedKey.id.slice(0, 16)}`,
    };
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const { siteUrl, siteHost } = await normalizeGhostApiUrl(ctx.siteUrl);
    const { token, keyId } = mintGhostAdminJwt(ctx.secret, false);
    const expectedOrigin = new URL(siteUrl).origin;
    const siteEndpoint = `${siteUrl}/ghost/api/admin/site/`;

    const resp = await safeVerifiedExternalFetch(
      siteEndpoint,
      expectedOrigin,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Ghost ${token}`,
          'User-Agent': 'FolioDesk/1.0',
        },
      },
      'Ghost Admin API'
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new PublishingError(
        'Ghost rejected the Admin API Key. Verify the {id}:{secret} key from Ghost Settings > Integrations.',
        401
      );
    }
    if (!resp.ok) {
      throw new PublishingError(
        `Ghost Admin API returned HTTP ${resp.status} while verifying site details.`,
        502
      );
    }

    const data = (await resp.json().catch(() => ({}))) as { site?: { title?: string } };
    return {
      siteUrl,
      siteHost,
      accountLabel: data.site?.title ? `${data.site.title} (${keyId.slice(0, 8)})` : `key:${keyId.slice(0, 16)}`,
    };
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const cleanUrl = ctx.siteUrl.replace(/\/+$/, '');
    const endpoint = `${cleanUrl}/ghost/api/admin/posts/?source=html`;
    const { token } = mintGhostAdminJwt(ctx.secret || 'dryrun:0123456789abcdef', true);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Ghost ${token}`,
      'User-Agent': 'FolioDesk/1.0',
    };

    const postObject: Record<string, unknown> = {
      title: payload.title,
      html: payload.htmlContent,
      slug: payload.slug,
      custom_excerpt: payload.excerpt.slice(0, 300),
      tags: payload.tags.map((name) => ({ name })),
      status: payload.status === 'published' ? 'published' : 'draft',
    };
    if (payload.featuredImageUrl) {
      postObject.feature_image = payload.featuredImageUrl;
    }

    return {
      method: 'POST',
      endpoint,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: { posts: [postObject] },
    };
  },

  async publish(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): Promise<PublishResultWithInspection> {
    const startMs = Date.now();
    const { siteUrl } = await normalizeGhostApiUrl(ctx.siteUrl);
    const { token } = mintGhostAdminJwt(ctx.secret, false);
    const prepared = this.buildRequest({ ...ctx, siteUrl }, payload);
    prepared.headers.Authorization = `Ghost ${token}`;
    prepared.maskedHeaders = maskRequestHeaders(prepared.headers);

    const expectedOrigin = new URL(siteUrl).origin;
    const resp = await safeVerifiedExternalFetch(
      prepared.endpoint,
      expectedOrigin,
      {
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.payload),
      },
      'Ghost Admin API'
    );

    const responseBody = await resp.json().catch(async () => ({
      raw: await resp.text().catch(() => ''),
    }));

    if (!resp.ok) {
      const inspection = {
        platform: 'ghost' as const,
        dryRun: false,
        method: prepared.method,
        endpoint: prepared.endpoint,
        headers: prepared.maskedHeaders,
        payload: prepared.payload,
        responseStatus: resp.status,
        responseBody,
        durationMs: Date.now() - startMs,
        timestampMs: Date.now(),
      };
      throw new PublishingError(
        `Ghost Admin API returned HTTP ${resp.status}.`,
        resp.status === 401 || resp.status === 403 ? resp.status : resp.status === 422 ? 422 : 502,
        { responseBody, inspection }
      );
    }

    const createdPost = (responseBody as { posts?: Array<{ id?: string; url?: string; status?: string }> })?.posts?.[0];
    if (!createdPost?.id) {
      throw new PublishingError('Ghost did not return a created post ID.', 502, { responseBody });
    }

    const externalUrl = createdPost.url || `${siteUrl}/ghost/#/editor/post/${createdPost.id}`;
    return {
      sync: {
        platform: 'ghost',
        postId: String(createdPost.id),
        externalUrl,
        editUrl: `${siteUrl}/ghost/#/editor/post/${createdPost.id}`,
        siteUrl,
        status: payload.status,
        dryRun: false,
        tagCount: payload.tags.length,
        syncedAtMs: Date.now(),
      },
      inspection: {
        platform: 'ghost',
        dryRun: false,
        method: prepared.method,
        endpoint: prepared.endpoint,
        headers: prepared.maskedHeaders,
        payload: prepared.payload,
        responseStatus: resp.status,
        responseBody,
        durationMs: Date.now() - startMs,
        timestampMs: Date.now(),
      },
    };
  },
};
