import type { PublishPayload } from '../../src/types.ts';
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

const BEEHIIV_ORIGIN = 'https://api.beehiiv.com';

export const beehiivAdapter: BlogPublisher = {
  platform: 'beehiiv',

  async normalizeConnection(input: PublisherConnectionInput) {
    const publicationId = String(input.config?.publicationId || '').trim();
    if (!publicationId || !/^[a-zA-Z0-9_-]{4,120}$/.test(publicationId)) {
      throw new PublishingError('Please enter a valid Beehiiv Publication ID (e.g., pub_...).', 400);
    }
    return {
      siteUrl: BEEHIIV_ORIGIN,
      siteHost: 'api.beehiiv.com',
      accountLabel: input.accountLabel?.trim() || publicationId,
      config: { publicationId },
    };
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const normalized = await this.normalizeConnection({
      platform: 'beehiiv',
      secret: ctx.secret,
      config: ctx.config,
      accountLabel: ctx.accountLabel,
    });
    const publicationId = normalized.config!.publicationId!;
    const endpoint = `${BEEHIIV_ORIGIN}/v2/publications/${encodeURIComponent(publicationId)}`;

    const resp = await safeVerifiedExternalFetch(
      endpoint,
      BEEHIIV_ORIGIN,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${ctx.secret}`,
          'User-Agent': 'FolioDesk/1.0',
        },
      },
      'Beehiiv API v2'
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new PublishingError('Beehiiv rejected the API key.', 401);
    }
    if (!resp.ok) {
      throw new PublishingError(
        `Beehiiv returned HTTP ${resp.status} for publication ${publicationId}.`,
        resp.status === 404 ? 404 : 502
      );
    }

    const data = (await resp.json().catch(() => ({}))) as { data?: { name?: string } };
    return {
      siteUrl: BEEHIIV_ORIGIN,
      siteHost: 'api.beehiiv.com',
      accountLabel: data.data?.name || publicationId,
    };
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const publicationId = (ctx.config?.publicationId || 'pub_default').trim();
    const endpoint = `${BEEHIIV_ORIGIN}/v2/publications/${encodeURIComponent(publicationId)}/posts`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ctx.secret || 'dry-run-token'}`,
      'User-Agent': 'FolioDesk/1.0',
    };

    const bodyPayload: Record<string, unknown> = {
      title: payload.title,
      subtitle: payload.excerpt,
      body_content: payload.htmlContent,
      status: payload.status === 'published' ? 'confirmed' : 'draft',
    };
    if (payload.featuredImageUrl) {
      bodyPayload.thumbnail_url = payload.featuredImageUrl;
    }

    return {
      method: 'POST',
      endpoint,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: bodyPayload,
    };
  },

  async publish(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): Promise<PublishResultWithInspection> {
    const startMs = Date.now();
    const prepared = this.buildRequest(ctx, payload);

    const resp = await safeVerifiedExternalFetch(
      prepared.endpoint,
      BEEHIIV_ORIGIN,
      {
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.payload),
      },
      'Beehiiv API v2'
    );

    const responseBody = (await resp.json().catch(async () => ({
      raw: await resp.text().catch(() => ''),
    }))) as { data?: { id?: string; web_url?: string } };

    const inspection = {
      platform: 'beehiiv' as const,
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

    if (!resp.ok) {
      throw new PublishingError(
        `Beehiiv API v2 returned HTTP ${resp.status}.`,
        resp.status === 401 || resp.status === 403 ? resp.status : resp.status === 422 ? 422 : 502,
        { responseBody, inspection }
      );
    }

    const postId = String(responseBody.data?.id || '');
    if (!postId) {
      throw new PublishingError('Beehiiv did not return a created post ID.', 502, {
        responseBody,
        inspection,
      });
    }

    return {
      sync: {
        platform: 'beehiiv',
        postId,
        externalUrl: responseBody.data?.web_url || 'https://app.beehiiv.com/posts',
        siteUrl: BEEHIIV_ORIGIN,
        status: payload.status,
        dryRun: false,
        syncedAtMs: Date.now(),
      },
      inspection,
    };
  },
};
