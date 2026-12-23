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

const BLOGGER_ORIGIN = 'https://www.googleapis.com';

export const bloggerAdapter: BlogPublisher = {
  platform: 'blogger',

  async normalizeConnection(input: PublisherConnectionInput) {
    const blogId = String(input.config?.blogId || '').trim();
    if (!blogId || !/^[a-zA-Z0-9_-]{3,80}$/.test(blogId)) {
      throw new PublishingError(
        'Please enter a valid Blogger Blog ID (found in your Blogger dashboard URL: blogger.com/blog/posts/{blogId}).',
        400
      );
    }
    return {
      siteUrl: BLOGGER_ORIGIN,
      siteHost: 'www.googleapis.com',
      accountLabel: input.accountLabel?.trim() || `blog:${blogId}`,
      config: { blogId },
    };
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const normalized = await this.normalizeConnection({
      platform: 'blogger',
      secret: ctx.secret,
      config: ctx.config,
      accountLabel: ctx.accountLabel,
    });
    const blogId = normalized.config!.blogId!;
    const endpoint = `${BLOGGER_ORIGIN}/blogger/v3/blogs/${encodeURIComponent(blogId)}`;

    const resp = await safeVerifiedExternalFetch(
      endpoint,
      BLOGGER_ORIGIN,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${ctx.secret}`,
          'User-Agent': 'FolioDesk/1.0',
        },
      },
      'Google Blogger API v3'
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new PublishingError(
        'Blogger API rejected the Google OAuth 2.0 access token. Ensure the token is valid and includes the https://www.googleapis.com/auth/blogger scope.',
        401
      );
    }
    if (!resp.ok) {
      throw new PublishingError(
        `Google Blogger API v3 returned HTTP ${resp.status} for Blog ID ${blogId}.`,
        resp.status === 404 ? 404 : 502
      );
    }

    const data = (await resp.json().catch(() => ({}))) as { id?: string; name?: string; url?: string };
    return {
      siteUrl: BLOGGER_ORIGIN,
      siteHost: 'www.googleapis.com',
      accountLabel: data.name ? `${data.name} (${blogId})` : `blog:${blogId}`,
    };
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const blogId = (ctx.config?.blogId || '1234567890').trim();
    const isDraft = payload.status === 'draft';
    const endpoint = `${BLOGGER_ORIGIN}/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/?isDraft=${isDraft}`;

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ctx.secret || 'dry-run-oauth-token'}`,
      'User-Agent': 'FolioDesk/1.0',
    };

    return {
      method: 'POST',
      endpoint,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: {
        kind: 'blogger#post',
        title: payload.title,
        content: payload.htmlContent,
        labels: payload.tags,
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
      BLOGGER_ORIGIN,
      {
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.payload),
      },
      'Google Blogger API v3'
    );

    const responseBody = (await resp.json().catch(async () => ({
      raw: await resp.text().catch(() => ''),
    }))) as { id?: string; url?: string; blog?: { id?: string }; status?: string };

    const inspection = {
      platform: 'blogger' as const,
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
        `Google Blogger API v3 returned HTTP ${resp.status}.`,
        resp.status === 401 || resp.status === 403
          ? resp.status
          : resp.status === 400 || resp.status === 422
            ? 422
            : resp.status === 429
              ? 429
              : 502,
        { responseBody, inspection }
      );
    }

    const postId = String(responseBody.id || '');
    if (!postId) {
      throw new PublishingError('Google Blogger API v3 did not return a created post ID.', 502, {
        responseBody,
        inspection,
      });
    }

    const blogId = ctx.config?.blogId || responseBody.blog?.id || '';
    const editUrl = blogId
      ? `https://www.blogger.com/blog/post/edit/${encodeURIComponent(blogId)}/${encodeURIComponent(postId)}`
      : undefined;

    return {
      sync: {
        platform: 'blogger',
        postId,
        externalUrl: responseBody.url || editUrl || 'https://www.blogger.com',
        editUrl,
        siteUrl: BLOGGER_ORIGIN,
        status: payload.status,
        dryRun: false,
        tagCount: payload.tags.length,
        syncedAtMs: Date.now(),
      },
      inspection,
    };
  },
};
