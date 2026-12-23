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

const WEBFLOW_ORIGIN = 'https://api.webflow.com';

function sanitizeWebflowFieldSlugs(config?: PublisherConnectionInput['config']) {
  return {
    nameField: (config?.nameField || 'name').trim() || 'name',
    slugField: (config?.slugField || 'slug').trim() || 'slug',
    bodyField: (config?.bodyField || 'post-body').trim() || 'post-body',
    excerptField: (config?.excerptField || 'post-summary').trim() || 'post-summary',
    imageField: (config?.imageField || 'main-image').trim() || 'main-image',
  };
}

export const webflowAdapter: BlogPublisher = {
  platform: 'webflow',

  async normalizeConnection(input: PublisherConnectionInput) {
    const collectionId = String(input.config?.collectionId || '').trim();
    if (!collectionId || !/^[a-zA-Z0-9_-]{4,120}$/.test(collectionId)) {
      throw new PublishingError('Please enter a valid Webflow CMS Collection ID.', 400);
    }
    const fieldSlugs = sanitizeWebflowFieldSlugs(input.config);
    return {
      siteUrl: WEBFLOW_ORIGIN,
      siteHost: 'api.webflow.com',
      accountLabel: input.accountLabel?.trim() || `collection:${collectionId}`,
      config: {
        collectionId,
        ...fieldSlugs,
      },
    };
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const normalized = await this.normalizeConnection({
      platform: 'webflow',
      secret: ctx.secret,
      config: ctx.config,
      accountLabel: ctx.accountLabel,
    });
    const collectionId = normalized.config!.collectionId!;
    const endpoint = `${WEBFLOW_ORIGIN}/v2/collections/${encodeURIComponent(collectionId)}`;

    const resp = await safeVerifiedExternalFetch(
      endpoint,
      WEBFLOW_ORIGIN,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${ctx.secret}`,
          'User-Agent': 'FolioDesk/1.0',
        },
      },
      'Webflow API v2'
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new PublishingError('Webflow rejected the API token or lacks CMS scopes.', 401);
    }
    if (!resp.ok) {
      throw new PublishingError(
        `Webflow returned HTTP ${resp.status} for collection ${collectionId}.`,
        resp.status === 404 ? 404 : 502
      );
    }

    const data = (await resp.json().catch(() => ({}))) as { displayName?: string; slug?: string };
    return {
      siteUrl: WEBFLOW_ORIGIN,
      siteHost: 'api.webflow.com',
      accountLabel: data.displayName || data.slug || `collection:${collectionId}`,
    };
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const collectionId = (ctx.config?.collectionId || 'collection-id').trim();
    const fields = sanitizeWebflowFieldSlugs(ctx.config);
    const liveSuffix = payload.status === 'published' ? '/live' : '';
    const endpoint = `${WEBFLOW_ORIGIN}/v2/collections/${encodeURIComponent(collectionId)}/items${liveSuffix}`;

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ctx.secret || 'dry-run-token'}`,
      'User-Agent': 'FolioDesk/1.0',
    };

    const fieldData: Record<string, unknown> = {
      [fields.nameField]: payload.title,
      [fields.slugField]: payload.slug,
      [fields.bodyField]: payload.htmlContent,
      [fields.excerptField]: payload.excerpt,
    };
    if (payload.featuredImageUrl) {
      fieldData[fields.imageField] = payload.featuredImageUrl;
    }

    return {
      method: 'POST',
      endpoint,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: {
        isArchived: false,
        isDraft: payload.status === 'draft',
        fieldData,
      },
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
      WEBFLOW_ORIGIN,
      {
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.payload),
      },
      'Webflow API v2'
    );

    const responseBody = await resp.json().catch(async () => ({
      raw: await resp.text().catch(() => ''),
    }));

    if (!resp.ok) {
      const inspection = {
        platform: 'webflow' as const,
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
        `Webflow CMS API returned HTTP ${resp.status}. Check your field slugs and collection permissions.`,
        resp.status === 401 || resp.status === 403 ? resp.status : resp.status === 400 || resp.status === 422 ? 422 : 502,
        { responseBody, inspection }
      );
    }

    const itemId = String((responseBody as { id?: string })?.id || '');
    if (!itemId) {
      throw new PublishingError('Webflow did not return a created item ID.', 502, { responseBody });
    }

    return {
      sync: {
        platform: 'webflow',
        postId: itemId,
        externalUrl: `https://webflow.com/design`,
        siteUrl: WEBFLOW_ORIGIN,
        status: payload.status,
        dryRun: false,
        syncedAtMs: Date.now(),
      },
      inspection: {
        platform: 'webflow',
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
