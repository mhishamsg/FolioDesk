import type { GeneratedBlog, PublishPayload } from '../../src/types.ts';
import {
  WordPressError,
  pushBlogToWordPress,
  validateAndNormalizeWpSiteUrl,
  verifyWordPressConnection,
} from '../wordpressService.ts';
import {
  PublishingError,
  maskRequestHeaders,
  type BlogPublisher,
  type PublisherConnectionInput,
  type PublisherExecutionContext,
  type PublisherPreparedRequest,
  type PublishResultWithInspection,
} from './types.ts';

function buildBasicHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

export const wordpressAdapter: BlogPublisher = {
  platform: 'wordpress',

  async normalizeConnection(input: PublisherConnectionInput) {
    const username = String(input.accountLabel || '').trim();
    if (!username || username.length > 120) {
      throw new PublishingError('Please enter a valid WordPress username (max 120 characters).', 400);
    }
    try {
      const { siteUrl, siteHost } = await validateAndNormalizeWpSiteUrl(String(input.siteUrl || ''));
      return { siteUrl, siteHost, accountLabel: username };
    } catch (err) {
      if (err instanceof WordPressError) {
        throw new PublishingError(err.message, err.status);
      }
      throw err;
    }
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const normalized = await this.normalizeConnection({
      platform: 'wordpress',
      siteUrl: ctx.siteUrl,
      accountLabel: ctx.accountLabel,
      secret: ctx.secret,
    });
    try {
      const verified = await verifyWordPressConnection({
        siteUrl: normalized.siteUrl,
        wpUsername: normalized.accountLabel,
        applicationPassword: ctx.secret,
      });
      return {
        siteUrl: normalized.siteUrl,
        siteHost: normalized.siteHost,
        accountLabel: verified.wpDisplayName || normalized.accountLabel,
      };
    } catch (err) {
      if (err instanceof WordPressError) {
        throw new PublishingError(err.message, err.status);
      }
      throw err;
    }
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const cleanSiteUrl = ctx.siteUrl.replace(/\/+$/, '');
    const endpoint = `${cleanSiteUrl}/wp-json/wp/v2/posts`;
    const authHeader = buildBasicHeader(ctx.accountLabel || 'wp-user', ctx.secret || 'dry-run-token');
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authHeader,
      'User-Agent': 'FolioDesk/1.0',
    };

    const wpBody: Record<string, unknown> = {
      title: payload.title,
      content: payload.htmlContent,
      excerpt: payload.excerpt,
      slug: payload.slug,
      status: payload.status === 'published' ? 'publish' : 'draft',
    };
    if (payload.tags.length > 0) {
      wpBody.tags = payload.tags;
    }
    if (payload.featuredImageUrl) {
      wpBody.meta = { foliodesk_featured_image_url: payload.featuredImageUrl };
    }

    return {
      method: 'POST',
      endpoint,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: wpBody,
    };
  },

  async publish(
    ctx: PublisherExecutionContext,
    payload: PublishPayload,
    blog?: GeneratedBlog
  ): Promise<PublishResultWithInspection> {
    const startMs = Date.now();
    const prepared = this.buildRequest(ctx, payload);
    const targetBlog: GeneratedBlog = blog || {
      category: 'tech_seo',
      categoryLabel: 'Editorial',
      ruleFile: 'custom',
      blogTitle: payload.title,
      wordpressExcerpt: payload.excerpt,
      blogBodyHtml: payload.htmlContent,
      socialMediaPost: '',
      hashtags: payload.tags,
    };

    try {
      const wpRes = await pushBlogToWordPress({
        siteUrl: ctx.siteUrl,
        wpUsername: ctx.accountLabel,
        applicationPassword: ctx.secret,
        blog: targetBlog,
        status: payload.status,
        slug: payload.slug,
      });

      const externalUrl = wpRes.previewUrl || wpRes.editUrl;
      return {
        sync: {
          platform: 'wordpress',
          postId: String(wpRes.postId),
          externalUrl,
          editUrl: wpRes.editUrl,
          siteUrl: wpRes.siteUrl,
          status: payload.status,
          dryRun: false,
          tagCount: wpRes.tagCount,
          metaApplied: wpRes.metaApplied,
          warning: wpRes.warning,
          syncedAtMs: wpRes.syncedAtMs,
        },
        inspection: {
          platform: 'wordpress',
          dryRun: false,
          method: prepared.method,
          endpoint: prepared.endpoint,
          headers: prepared.maskedHeaders,
          payload: prepared.payload,
          responseStatus: wpRes.responseStatus,
          responseBody: wpRes.responseBody,
          durationMs: Date.now() - startMs,
          timestampMs: Date.now(),
        },
      };
    } catch (err) {
      if (err instanceof WordPressError) {
        throw new PublishingError(err.message, err.status);
      }
      throw err;
    }
  },
};
