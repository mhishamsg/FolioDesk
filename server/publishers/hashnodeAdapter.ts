import type { PublishPayload } from '../../src/types.ts';
import {
  PublishingError,
  htmlToMarkdown,
  maskRequestHeaders,
  safeVerifiedExternalFetch,
  slugifyTitle,
  type BlogPublisher,
  type PublisherConnectionInput,
  type PublisherExecutionContext,
  type PublisherPreparedRequest,
  type PublishResultWithInspection,
} from './types.ts';

const HASHNODE_ORIGIN = 'https://gql.hashnode.com';

const PUBLISH_POST_MUTATION = `mutation PublishPost($input: PublishPostInput!) {
  publishPost(input: $input) {
    post {
      id
      title
      slug
      url
    }
  }
}`;

const CREATE_DRAFT_MUTATION = `mutation CreateDraft($input: CreateDraftInput!) {
  createDraft(input: $input) {
    draft {
      id
      title
      slug
    }
  }
}`;

export const hashnodeAdapter: BlogPublisher = {
  platform: 'hashnode',

  async normalizeConnection(input: PublisherConnectionInput) {
    const publicationId = String(input.config?.publicationId || '').trim();
    if (!publicationId || !/^[a-zA-Z0-9_-]{4,120}$/.test(publicationId)) {
      throw new PublishingError('Please enter a valid Hashnode Publication ID.', 400);
    }
    return {
      siteUrl: HASHNODE_ORIGIN,
      siteHost: 'gql.hashnode.com',
      accountLabel: input.accountLabel?.trim() || `pub:${publicationId}`,
      config: { publicationId },
    };
  },

  async verifyConnection(ctx: PublisherExecutionContext) {
    const normalized = await this.normalizeConnection({
      platform: 'hashnode',
      secret: ctx.secret,
      config: ctx.config,
      accountLabel: ctx.accountLabel,
    });
    const publicationId = normalized.config!.publicationId!;

    const resp = await safeVerifiedExternalFetch(
      HASHNODE_ORIGIN,
      HASHNODE_ORIGIN,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: ctx.secret,
          'User-Agent': 'FolioDesk/1.0',
        },
        body: JSON.stringify({
          query: `query Publication($id: ObjectId!) { publication(id: $id) { id title url } }`,
          variables: { id: publicationId },
        }),
      },
      'Hashnode GraphQL API'
    );

    if (resp.status === 401 || resp.status === 403) {
      throw new PublishingError('Hashnode rejected the Personal Access Token.', 401);
    }
    if (!resp.ok) {
      throw new PublishingError(`Hashnode returned HTTP ${resp.status} while verifying publication.`, 502);
    }

    const body = (await resp.json().catch(() => ({}))) as {
      errors?: Array<{ message?: string }>;
      data?: { publication?: { id?: string; title?: string; url?: string } };
    };
    if (Array.isArray(body.errors) && body.errors.length > 0) {
      throw new PublishingError(body.errors[0]?.message || 'Hashnode GraphQL error.', 400);
    }
    if (!body.data?.publication?.id) {
      throw new PublishingError('Hashnode publication not found for the supplied ID.', 404);
    }

    return {
      siteUrl: HASHNODE_ORIGIN,
      siteHost: 'gql.hashnode.com',
      accountLabel: body.data.publication.title || `pub:${publicationId}`,
    };
  },

  buildRequest(
    ctx: PublisherExecutionContext,
    payload: PublishPayload
  ): PublisherPreparedRequest {
    const publicationId = (ctx.config?.publicationId || 'publication-id').trim();
    const markdownContent = payload.markdownContent?.trim()
      ? payload.markdownContent.trim()
      : htmlToMarkdown(payload.htmlContent);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: ctx.secret || 'dry-run-token',
      'User-Agent': 'FolioDesk/1.0',
    };

    const tagInputs = payload.tags.map((name) => ({
      name,
      slug: slugifyTitle(name),
    }));

    const baseInput: Record<string, unknown> = {
      publicationId,
      title: payload.title,
      contentMarkdown: markdownContent,
      slug: payload.slug,
      tags: tagInputs,
    };
    if (payload.excerpt) {
      baseInput.subtitle = payload.excerpt.slice(0, 250);
    }
    if (payload.featuredImageUrl) {
      baseInput.coverImageOptions = { coverImageURL: payload.featuredImageUrl };
    }

    const query =
      payload.status === 'published' ? PUBLISH_POST_MUTATION : CREATE_DRAFT_MUTATION;

    return {
      method: 'POST',
      endpoint: HASHNODE_ORIGIN,
      headers,
      maskedHeaders: maskRequestHeaders(headers),
      payload: {
        query,
        variables: { input: baseInput },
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
      HASHNODE_ORIGIN,
      {
        method: 'POST',
        headers: prepared.headers,
        body: JSON.stringify(prepared.payload),
      },
      'Hashnode GraphQL API'
    );

    const responseBody = (await resp.json().catch(async () => ({
      raw: await resp.text().catch(() => ''),
    }))) as {
      errors?: Array<{ message?: string }>;
      data?: {
        publishPost?: { post?: { id?: string; url?: string } };
        createDraft?: { draft?: { id?: string; slug?: string } };
      };
    };

    const inspection = {
      platform: 'hashnode' as const,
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
        `Hashnode GraphQL API returned HTTP ${resp.status}.`,
        resp.status === 401 || resp.status === 403 ? resp.status : resp.status === 429 ? 429 : 502,
        { responseBody, inspection }
      );
    }

    if (Array.isArray(responseBody.errors) && responseBody.errors.length > 0) {
      throw new PublishingError(
        `Hashnode GraphQL error: ${responseBody.errors.map((e) => e.message).join('; ')}`,
        422,
        { responseBody, inspection }
      );
    }

    const published = responseBody.data?.publishPost?.post;
    const drafted = responseBody.data?.createDraft?.draft;
    const postId = published?.id || drafted?.id || '';
    if (!postId) {
      throw new PublishingError('Hashnode did not return a post or draft ID.', 502, {
        responseBody,
        inspection,
      });
    }

    const externalUrl =
      published?.url || `https://hashnode.com/draft/${postId}`;

    return {
      sync: {
        platform: 'hashnode',
        postId,
        externalUrl,
        editUrl: externalUrl,
        siteUrl: HASHNODE_ORIGIN,
        status: payload.status,
        dryRun: false,
        tagCount: payload.tags.length,
        syncedAtMs: Date.now(),
      },
      inspection,
    };
  },
};
