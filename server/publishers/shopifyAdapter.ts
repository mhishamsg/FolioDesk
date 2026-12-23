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

const SHOPIFY_API_VERSION = '2025-01';

const ARTICLE_CREATE_MUTATION = `mutation ArticleCreate($article: ArticleCreateInput!) {
  articleCreate(article: $article) {
    article {
      id
      title
      handle
      isPublished
    }
    userErrors {
      code
      field
      message
    }
  }
}`;

function normalizeShopifyBlogId(rawBlogId: string): string {
  const trimmed = (rawBlogId || '').trim();
  if (!trimmed) {
    throw new PublishingError('Shopify Blog ID is required (e.g., gid://shopify/Blog/123456).', 400);
  }
  if (/^\d+$/.test(trimmed)) {
    return `gid://shopify/Blog/${trimmed}`;
  }
  if (/^gid:\/\/shopify\/Blog\/\d+$/i.test(trimmed)) {
    return trimmed;
  }
  throw new PublishingError(
    'Shopify Blog ID must be numeric or a gid://shopify/Blog/{id} identifier.',
    400
  );
}

async function normalizeShopDomain(rawDomain: string): Promise<{ siteUrl: string; siteHost: string }> {
  const trimmed = (rawDomain || '').trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const validated = await validatePublicHttpsUrl(withScheme, 'Shopify Shop Domain');
    return {
      siteUrl: validated.origin.slice(0, 256),
      siteHost: validated.host,
    };
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new PublishingError(err.message, err.status);
    }
    throw err;
  }
}

export const shopifyAdapter: BlogPublisher = {
  platform: 'shopify',

  async normalizeConnection(input: PublisherConnectionInput) {
    const { siteUrl, siteHost } = await normalizeShopDomain(String(input.siteUrl || ''));
    const blogId = normalizeShopifyBlogId(String(input.config?.blogId || ''));
    return {
      siteUrl,
      siteHost,
      accountLabel: input.accountLabel?.trim() || `${siteHost}`,
      config: { blogId },
    };
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const { siteUrl, siteHost } = await normalizeShopDomain(ctx.siteUrl);
    const blogId = normalizeShopifyBlogId(String(ctx.config?.blogId || ''));
    const endpoint = `${siteUrl}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;

    const resp = await safeVerifiedExternalFetch(
      endpoint,
      siteUrl,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': ctx.secret,
          'User-Agent': 'FolioDesk/1.0',
        },
        body: JSON.stringify({
          query: `{ shop { name myshopifyDomain } }`,
        }),
      },
      'Shopify GraphQL Admin API'
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new PublishingError('Shopify rejected the Admin Access Token.', 401);
    }
    if (!resp.ok) {
      throw new PublishingError(`Shopify returned HTTP ${resp.status} while verifying store.`, 502);
    }

    const body = (await resp.json().catch(() => ({}))) as {
      errors?: Array<{ message?: string }>;
      data?: { shop?: { name?: string } };
    };
    if (Array.isArray(body.errors) && body.errors.length > 0) {
      throw new PublishingError(body.errors[0]?.message || 'Shopify GraphQL error.', 400);
    }

    return {
      siteUrl,
      siteHost,
      accountLabel: body.data?.shop?.name ? `${body.data.shop.name} (${blogId.split('/').pop()})` : siteHost,
    };
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const cleanOrigin = ctx.siteUrl.replace(/\/+$/, '');
    const endpoint = `${cleanOrigin}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;
    const blogId = ctx.config?.blogId?.trim() || 'gid://shopify/Blog/123456789';

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': ctx.secret || 'dry-run-token',
      'User-Agent': 'FolioDesk/1.0',
    };

    const articleInput: Record<string, unknown> = {
      blogId,
      title: payload.title,
      handle: payload.slug,
      body: payload.htmlContent,
      summary: payload.excerpt,
      isPublished: payload.status === 'published',
    };
    if (payload.tags.length > 0) {
      articleInput.tags = payload.tags;
    }
    if (payload.featuredImageUrl) {
      articleInput.image = { url: payload.featuredImageUrl };
    }

    return {
      method: 'POST',
      endpoint,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: {
        query: ARTICLE_CREATE_MUTATION,
        variables: { article: articleInput },
      },
    };
  },

  async publish(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): Promise<PublishResultWithInspection> {
    const startMs = Date.now();
    const { siteUrl } = await normalizeShopDomain(ctx.siteUrl);
    const prepared = this.buildRequest({ ...ctx, siteUrl }, payload);

    const resp = await safeVerifiedExternalFetch(
      prepared.endpoint,
      siteUrl,
      {
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.payload),
      },
      'Shopify GraphQL Admin API'
    );

    const responseBody = (await resp.json().catch(async () => ({
      raw: await resp.text().catch(() => ''),
    }))) as {
      errors?: Array<{ message?: string }>;
      data?: {
        articleCreate?: {
          article?: { id?: string; handle?: string; isPublished?: boolean };
          userErrors?: Array<{ field?: string[]; message?: string }>;
        };
      };
    };

    const buildInspection = () => ({
      platform: 'shopify' as const,
      dryRun: false,
      method: prepared.method,
      endpoint: prepared.endpoint,
      headers: prepared.maskedHeaders,
      payload: prepared.payload,
      responseStatus: resp.status,
      responseBody,
      durationMs: Date.now() - startMs,
      timestampMs: Date.now(),
    });

    if (!resp.ok) {
      throw new PublishingError(
        `Shopify GraphQL Admin API returned HTTP ${resp.status}.`,
        resp.status === 401 || resp.status === 403 ? resp.status : resp.status === 429 ? 429 : 502,
        { responseBody, inspection: buildInspection() }
      );
    }

    if (Array.isArray(responseBody.errors) && responseBody.errors.length > 0) {
      throw new PublishingError(
        `Shopify GraphQL error: ${responseBody.errors.map((e) => e.message).join('; ')}`,
        422,
        { responseBody, inspection: buildInspection() }
      );
    }

    const userErrors = responseBody.data?.articleCreate?.userErrors || [];
    if (userErrors.length > 0) {
      throw new PublishingError(
        `Shopify validation error: ${userErrors.map((e) => e.message).join('; ')}`,
        422,
        { responseBody, inspection: buildInspection() }
      );
    }

    const created = responseBody.data?.articleCreate?.article;
    if (!created?.id) {
      throw new PublishingError('Shopify did not return an article ID.', 502, {
        responseBody,
        inspection: buildInspection(),
      });
    }

    const numericId = created.id.split('/').pop() || created.id;
    return {
      sync: {
        platform: 'shopify',
        postId: created.id,
        externalUrl: `${siteUrl}/admin/articles/${numericId}`,
        editUrl: `${siteUrl}/admin/articles/${numericId}`,
        siteUrl,
        status: payload.status,
        dryRun: false,
        tagCount: payload.tags.length,
        syncedAtMs: Date.now(),
      },
      inspection: buildInspection(),
    };
  },
};
