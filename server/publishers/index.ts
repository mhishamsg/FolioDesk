import crypto from 'crypto';
import type {
  ApiRequestInspection,
  GeneratedBlog,
  PublishPayload,
  PublishingPlatform,
  SimulatedErrorMode,
} from '../../src/types.ts';
import { beehiivAdapter } from './beehiivAdapter.ts';
import { bloggerAdapter } from './bloggerAdapter.ts';
import { ghostAdapter } from './ghostAdapter.ts';
import { hashnodeAdapter } from './hashnodeAdapter.ts';
import { shopifyAdapter } from './shopifyAdapter.ts';
import {
  PublishingError,
  type BlogPublisher,
  type PublisherExecutionContext,
  type PublisherPreparedRequest,
  type PublishResultWithInspection,
} from './types.ts';
import { webflowAdapter } from './webflowAdapter.ts';
import { wordpressAdapter } from './wordpressAdapter.ts';

export * from './types.ts';
export * from './vault.ts';

const PUBLISHER_REGISTRY: Record<PublishingPlatform, BlogPublisher> = {
  wordpress: wordpressAdapter,
  ghost: ghostAdapter,
  webflow: webflowAdapter,
  shopify: shopifyAdapter,
  beehiiv: beehiivAdapter,
  hashnode: hashnodeAdapter,
  blogger: bloggerAdapter,
};

export const SUPPORTED_PLATFORMS: PublishingPlatform[] = [
  'wordpress',
  'ghost',
  'webflow',
  'shopify',
  'beehiiv',
  'hashnode',
  'blogger',
];

export function isSupportedPlatform(value: string): value is PublishingPlatform {
  return SUPPORTED_PLATFORMS.includes(value as PublishingPlatform);
}

export function getPublisherAdapter(platform: PublishingPlatform): BlogPublisher {
  const adapter = PUBLISHER_REGISTRY[platform];
  if (!adapter) {
    throw new PublishingError(`Unsupported publishing platform: ${platform}`, 400);
  }
  return adapter;
}

function validatePayloadBeforeDispatch(payload: PublishPayload): void {
  if (!payload.title || !payload.title.trim()) {
    throw new PublishingError('Post title is required before publishing.', 422);
  }
  if (!payload.htmlContent.trim() && !payload.markdownContent.trim()) {
    throw new PublishingError('Post body content is required before publishing.', 422);
  }
}

function buildSimulatedSampleUrl(
  ctx: PublisherExecutionContext,
  payload: PublishPayload,
  mockId: string
): string {
  const cleanHost = ctx.siteHost || 'sandbox.example.com';
  switch (ctx.platform) {
    case 'wordpress':
      return `${ctx.siteUrl.replace(/\/+$/, '')}/?p=${mockId}&preview=true`;
    case 'ghost':
      return `${ctx.siteUrl.replace(/\/+$/, '')}/p/${mockId}/`;
    case 'webflow':
      return `https://${cleanHost}/collections/${ctx.config?.collectionId || 'blog'}/items/${mockId}`;
    case 'shopify':
      return `${ctx.siteUrl.replace(/\/+$/, '')}/blogs/news/${payload.slug}`;
    case 'beehiiv':
      return `https://app.beehiiv.com/publications/${ctx.config?.publicationId || 'pub'}/posts/${mockId}`;
    case 'hashnode':
      return `https://hashnode.com/preview/${payload.slug}-${mockId}`;
    case 'blogger':
      return `https://sandbox.blogspot.com/2026/12/${payload.slug}.html`;
  }
}

function buildSimulatedSuccessResponse(
  platform: PublishingPlatform,
  payload: PublishPayload,
  mockId: string,
  sampleUrl: string
): unknown {
  switch (platform) {
    case 'wordpress':
      return {
        id: Number(mockId),
        slug: payload.slug,
        status: payload.status === 'published' ? 'publish' : 'draft',
        link: sampleUrl,
        title: { rendered: payload.title },
        dryRun: true,
      };
    case 'ghost':
      return {
        posts: [
          {
            id: mockId,
            slug: payload.slug,
            title: payload.title,
            status: payload.status,
            url: sampleUrl,
            dryRun: true,
          },
        ],
      };
    case 'webflow':
      return {
        id: mockId,
        isArchived: false,
        isDraft: payload.status === 'draft',
        fieldData: {
          name: payload.title,
          slug: payload.slug,
        },
        dryRun: true,
      };
    case 'shopify':
      return {
        data: {
          articleCreate: {
            article: {
              id: `gid://shopify/Article/${mockId}`,
              title: payload.title,
              handle: payload.slug,
              isPublished: payload.status === 'published',
            },
            userErrors: [],
          },
        },
        dryRun: true,
      };
    case 'beehiiv':
      return {
        data: {
          id: `post_${mockId}`,
          title: payload.title,
          status: payload.status === 'published' ? 'confirmed' : 'draft',
          web_url: sampleUrl,
        },
        dryRun: true,
      };
    case 'hashnode':
      return {
        data:
          payload.status === 'published'
            ? {
                publishPost: {
                  post: {
                    id: mockId,
                    title: payload.title,
                    slug: payload.slug,
                    url: sampleUrl,
                  },
                },
              }
            : {
                createDraft: {
                  draft: {
                    id: mockId,
                    title: payload.title,
                    slug: payload.slug,
                  },
                },
              },
        dryRun: true,
      };
    case 'blogger':
      return {
        kind: 'blogger#post',
        id: mockId,
        blog: { id: 'sandbox-blog' },
        url: sampleUrl,
        title: payload.title,
        status: payload.status === 'draft' ? 'DRAFT' : 'LIVE',
        labels: payload.tags,
        dryRun: true,
      };
  }
}

function buildSimulatedErrorResponse(
  platform: PublishingPlatform,
  mode: Exclude<SimulatedErrorMode, 'none'>
): { status: number; message: string; body: unknown } {
  if (mode === '401') {
    return {
      status: 401,
      message: `${platform} simulated HTTP 401 Unauthorized: API token or credentials are invalid or expired.`,
      body: {
        error: 'Unauthorized',
        statusCode: 401,
        platform,
        message: 'Simulated 401 Unauthorized response from Sandbox Mode.',
      },
    };
  }
  if (mode === '422') {
    return {
      status: 422,
      message: `${platform} simulated HTTP 422 Validation Error: verify required CMS fields, IDs, or slug format.`,
      body: {
        error: 'Unprocessable Entity',
        statusCode: 422,
        platform,
        details: [
          {
            field: 'payload',
            message: 'Simulated 422 validation error (e.g., slug collision or unmapped CMS field).',
          },
        ],
      },
    };
  }
  return {
    status: 429,
    message: `${platform} simulated HTTP 429 Rate Limit Exceeded: retry after backoff.`,
    body: {
      error: 'Too Many Requests',
      statusCode: 429,
      platform,
      retryAfterSeconds: 60,
      message: 'Simulated 429 API rate limit response from Sandbox Mode.',
    },
  };
}

export async function previewPublisherRequest(
  ctx: PublisherExecutionContext,
  payload: PublishPayload
): Promise<ApiRequestInspection> {
  const adapter = getPublisherAdapter(ctx.platform);
  await adapter.normalizeConnection({
    platform: ctx.platform,
    siteUrl: ctx.siteUrl,
    accountLabel: ctx.accountLabel,
    secret: ctx.secret,
    config: ctx.config,
    dryRun: true,
  });
  validatePayloadBeforeDispatch(payload);

  const prepared: PublisherPreparedRequest = await adapter.buildRequest(ctx, payload);
  return {
    platform: ctx.platform,
    dryRun: true,
    simulatedError: 'none',
    method: prepared.method,
    endpoint: prepared.endpoint,
    headers: prepared.maskedHeaders,
    payload: prepared.payload,
    responseStatus: 200,
    responseBody: {
      previewOnly: true,
      note: 'Payload formatted and headers masked; no external network call was made.',
    },
    durationMs: 0,
    timestampMs: Date.now(),
  };
}

export async function executeDryRunPublish(
  ctx: PublisherExecutionContext,
  payload: PublishPayload,
  simulateError: SimulatedErrorMode = 'none'
): Promise<PublishResultWithInspection> {
  const startMs = Date.now();
  const adapter = getPublisherAdapter(ctx.platform);

  const normalized = await adapter.normalizeConnection({
    platform: ctx.platform,
    siteUrl: ctx.siteUrl,
    accountLabel: ctx.accountLabel,
    secret: ctx.secret,
    config: ctx.config,
    dryRun: true,
  });
  validatePayloadBeforeDispatch(payload);

  const preparedCtx: PublisherExecutionContext = {
    ...ctx,
    siteUrl: normalized.siteUrl,
    siteHost: normalized.siteHost,
    accountLabel: normalized.accountLabel,
    config: normalized.config || ctx.config,
  };

  const prepared = await adapter.buildRequest(preparedCtx, payload);

  // Realistic ~800ms network latency simulation in Dry Run / Sandbox mode
  await new Promise((resolve) => setTimeout(resolve, 800));

  if (simulateError && simulateError !== 'none') {
    const simErr = buildSimulatedErrorResponse(ctx.platform, simulateError);
    const inspection: ApiRequestInspection = {
      platform: ctx.platform,
      dryRun: true,
      simulatedError: simulateError,
      method: prepared.method,
      endpoint: prepared.endpoint,
      headers: prepared.maskedHeaders,
      payload: prepared.payload,
      responseStatus: simErr.status,
      responseBody: simErr.body,
      durationMs: Date.now() - startMs,
      timestampMs: Date.now(),
    };
    throw new PublishingError(simErr.message, simErr.status, {
      responseBody: simErr.body,
      inspection,
    });
  }

  const numericMockId = String(10000 + crypto.randomInt(89999));
  const mockId =
    ctx.platform === 'wordpress' || ctx.platform === 'shopify'
      ? numericMockId
      : `${ctx.platform}-${crypto.randomBytes(4).toString('hex')}`;
  const sampleUrl = buildSimulatedSampleUrl(preparedCtx, payload, mockId);
  const simulatedBody = buildSimulatedSuccessResponse(ctx.platform, payload, mockId, sampleUrl);

  return {
    sync: {
      platform: ctx.platform,
      postId: mockId,
      externalUrl: sampleUrl,
      editUrl: sampleUrl,
      siteUrl: preparedCtx.siteUrl,
      status: payload.status,
      dryRun: true,
      tagCount: payload.tags.length,
      warning: `Dry Run Simulation succeeded (${ctx.platform}) — no live post was sent externally.`,
      syncedAtMs: Date.now(),
    },
    inspection: {
      platform: ctx.platform,
      dryRun: true,
      simulatedError: 'none',
      method: prepared.method,
      endpoint: prepared.endpoint,
      headers: prepared.maskedHeaders,
      payload: prepared.payload,
      responseStatus: 201,
      responseBody: simulatedBody,
      durationMs: Date.now() - startMs,
      timestampMs: Date.now(),
    },
  };
}

export async function executeLivePublish(
  ctx: PublisherExecutionContext,
  payload: PublishPayload,
  blog?: GeneratedBlog
): Promise<PublishResultWithInspection> {
  const adapter = getPublisherAdapter(ctx.platform);
  const normalized = await adapter.normalizeConnection({
    platform: ctx.platform,
    siteUrl: ctx.siteUrl,
    accountLabel: ctx.accountLabel,
    secret: ctx.secret,
    config: ctx.config,
    dryRun: false,
  });
  validatePayloadBeforeDispatch(payload);

  return adapter.publish(
    {
      ...ctx,
      siteUrl: normalized.siteUrl,
      siteHost: normalized.siteHost,
      accountLabel: normalized.accountLabel,
      config: normalized.config || ctx.config,
    },
    payload,
    blog
  );
}
