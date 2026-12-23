import type { GoogleGenAI } from '@google/genai';
import {
  extractLocalSearchTerms,
  getSahafiunIndexStats,
  searchCustomCrossLinkBuffer,
  searchLocalSahafiunIndex,
} from './sahafiunIndex.ts';
import { validatePublicHttpsUrl } from './urlSafety.ts';

export interface SahafiunCandidate {
  title: string;
  url: string;
  snippet: string;
  category?: string;
  source: 'local-index' | 'live-site';
  siteHost?: string;
}

export interface SahafiunSearchOutcome {
  candidates: SahafiunCandidate[];
  localIndexCount: number;
  localMatchCount: number;
  usedLiveSiteFallback: boolean;
  indexSourceLabel: string;
  checkedLiveSites: string[];
}

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'image'; mime_type: string; data: string };

function decodeHtmlEntities(input: string): string {
  const entities: Record<string, string> = {
    '&quot;': '"',
    '&#8217;': "'",
    '&rsquo;': "'",
    '&#8216;': "'",
    '&lsquo;': "'",
    '&#8220;': '"',
    '&ldquo;': '"',
    '&#8221;': '"',
    '&rdquo;': '"',
    '&#8211;': '-',
    '&ndash;': '-',
    '&#8212;': '; ',
    '&mdash;': '; ',
    '&nbsp;': ' ',
    '&amp;': '&',
  };
  let stripped = input || '';
  let prev = '';
  while (stripped !== prev) {
    prev = stripped;
    stripped = stripped.replace(/<[^>]*>/g, ' ');
  }
  return stripped
    .replace(/[<>]/g, ' ')
    .replace(
      /&quot;|&#8217;|&rsquo;|&#8216;|&lsquo;|&#8220;|&ldquo;|&#8221;|&rdquo;|&#8211;|&ndash;|&#8212;|&mdash;|&nbsp;|&amp;/g,
      (m) => entities[m] ?? m
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function normalizeLiveSiteUrl(rawUrl: string, targetOrigin: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const expected = new URL(targetOrigin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (cleanHostname(parsed.hostname) !== cleanHostname(expected.hostname)) {
      return null;
    }
    const p = parsed.pathname.replace(/\/+$/, '');
    if (!p || p === '' || p.startsWith('/wp-') || p.startsWith('/feed')) {
      return null;
    }
    if (
      p.startsWith('/category/') ||
      p.startsWith('/tag/') ||
      p.startsWith('/author/') ||
      p.startsWith('/page/')
    ) {
      return null;
    }
    return `${expected.origin}${p}/`;
  } catch {
    return null;
  }
}

async function resolveRedirectUrl(url: string, targetHost: string): Promise<string> {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  const host = parsed?.hostname.toLowerCase() ?? '';
  const cleanTarget = cleanHostname(targetHost);
  const isTargetHost =
    cleanHostname(host) === cleanTarget || host.endsWith(`.${cleanTarget}`);
  const isVertex =
    host === 'vertexaisearch.cloud.google.com' ||
    host.endsWith('.vertexaisearch.cloud.google.com');
  if (isTargetHost && !isVertex) {
    return url;
  }
  if (!parsed || parsed.protocol !== 'https:' || !isVertex) {
    return url;
  }
  try {
    await validatePublicHttpsUrl(parsed.toString(), 'Grounding redirect URL');
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(2000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; FolioDesk/1.0)',
      },
    });
    return resp.url || url;
  } catch {
    return url;
  }
}

interface WpPostRaw {
  link?: string;
  title?: { rendered?: string };
  excerpt?: { rendered?: string };
  _embedded?: {
    'wp:term'?: Array<Array<{ taxonomy?: string; name?: string }>>;
  };
}

async function fetchWordPressPostsForOrigin(
  siteOrigin: string,
  searchQuery?: string
): Promise<SahafiunCandidate[]> {
  try {
    const validated = await validatePublicHttpsUrl(siteOrigin, 'Live site URL');
    const base = new URL(validated.origin);
    const endpoint = new URL('/wp-json/wp/v2/posts', base);
    endpoint.searchParams.set('per_page', searchQuery ? '10' : '15');
    endpoint.searchParams.set('_embed', '1');
    if (searchQuery) {
      endpoint.searchParams.set('search', searchQuery);
    }

    const res = await fetch(endpoint.toString(), {
      signal: AbortSignal.timeout(3000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'FolioDesk/1.0',
      },
    });

    if (!res.ok) return [];
    const data = (await res.json()) as WpPostRaw[];
    if (!Array.isArray(data)) return [];

    const results: SahafiunCandidate[] = [];
    for (const post of data) {
      const normalized = post.link ? normalizeLiveSiteUrl(post.link, base.origin) : null;
      if (!normalized) continue;
      const title = decodeHtmlEntities(post.title?.rendered || '');
      const snippet = decodeHtmlEntities(post.excerpt?.rendered || '');
      let categoryName: string | undefined;
      const termGroups = post._embedded?.['wp:term'];
      if (Array.isArray(termGroups)) {
        for (const group of termGroups) {
          const cat = group.find((t) => t.taxonomy === 'category' && t.name);
          if (cat?.name) {
            categoryName = decodeHtmlEntities(cat.name);
            break;
          }
        }
      }
      if (title) {
        results.push({
          title,
          url: normalized,
          snippet: snippet.slice(0, 260),
          category: categoryName,
          source: 'live-site',
          siteHost: validated.host,
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchRssFeedForOrigin(siteOrigin: string): Promise<SahafiunCandidate[]> {
  try {
    const validated = await validatePublicHttpsUrl(siteOrigin, 'Live site RSS URL');
    const base = new URL(validated.origin);
    const feedPaths = ['/feed/', '/rss.xml'];

    for (const feedPath of feedPaths) {
      const feedUrl = new URL(feedPath, base);
      const res = await fetch(feedUrl.toString(), {
        signal: AbortSignal.timeout(3000),
        headers: {
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
          'User-Agent': 'FolioDesk/1.0',
        },
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const itemMatches = xml.match(/<item>([\s\S]*?)<\/item>/gi) || [];
      if (itemMatches.length === 0) continue;

      const results: SahafiunCandidate[] = [];
      for (const itemXml of itemMatches.slice(0, 20)) {
        const titleMatch = itemXml.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        const linkMatch = itemXml.match(/<link>([\s\S]*?)<\/link>/i);
        const descMatch = itemXml.match(
          /<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i
        );
        const catMatch = itemXml.match(/<category>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/category>/i);

        const normalized = linkMatch?.[1]
          ? normalizeLiveSiteUrl(linkMatch[1].trim(), base.origin)
          : null;
        const title = decodeHtmlEntities(titleMatch?.[1] || '');
        if (normalized && title) {
          results.push({
            title,
            url: normalized,
            snippet: decodeHtmlEntities(descMatch?.[1] || '').slice(0, 260),
            category: catMatch?.[1] ? decodeHtmlEntities(catMatch[1]) : undefined,
            source: 'live-site',
            siteHost: validated.host,
          });
        }
      }
      if (results.length > 0) return results;
    }
    return [];
  } catch {
    return [];
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallbackValue), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallbackValue);
      });
  });
}

async function searchViaGeminiGrounding(
  ai: GoogleGenAI,
  modelId: string,
  queries: string[],
  siteOrigin: string
): Promise<SahafiunCandidate[]> {
  try {
    const parsedOrigin = new URL(siteOrigin);
    const targetHost = cleanHostname(parsedOrigin.hostname);
    const queryList = queries.slice(0, 4).join(' | ');
    const prompt = [
      `Search site:${targetHost} for published articles across ANY category that relate to any of these topics or keywords: ${queryList}.`,
      `List the most relevant ${targetHost} articles you find with their titles and brief summaries.`,
    ].join('\n');

    const interaction = await withTimeout(
      ai.interactions.create({
        model: modelId,
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
      }),
      6000,
      null
    );
    if (!interaction) return [];

    const rawCited: Array<{ url: string; title?: string }> = [];
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url) {
                rawCited.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    const resolved = await Promise.all(
      rawCited.slice(0, 6).map(async (item): Promise<SahafiunCandidate | null> => {
        const finalUrl = await resolveRedirectUrl(item.url, targetHost);
        const normalized = normalizeLiveSiteUrl(finalUrl, parsedOrigin.origin);
        if (!normalized) return null;
        return {
          title: decodeHtmlEntities(item.title || normalized),
          url: normalized,
          snippet: '',
          source: 'live-site',
          siteHost: targetHost,
        };
      })
    );

    return resolved.filter((x): x is SahafiunCandidate => x !== null);
  } catch {
    return [];
  }
}

async function queryLiveOrigin(
  ai: GoogleGenAI,
  modelId: string,
  siteOrigin: string,
  liveQueries: string[],
  allowGrounding: boolean
): Promise<SahafiunCandidate[]> {
  const [wpSearchResults, wpRecentResults, rssResults] = await Promise.all([
    Promise.all(liveQueries.slice(0, 2).map((q) => fetchWordPressPostsForOrigin(siteOrigin, q))).then(
      (arr) => arr.flat()
    ),
    fetchWordPressPostsForOrigin(siteOrigin),
    fetchRssFeedForOrigin(siteOrigin),
  ]);

  const combinedFast = [...wpSearchResults, ...rssResults, ...wpRecentResults];
  const needGrounding = allowGrounding && combinedFast.length === 0;
  const groundedResults = needGrounding
    ? await searchViaGeminiGrounding(ai, modelId, liveQueries, siteOrigin)
    : [];

  return [...wpSearchResults, ...groundedResults, ...rssResults, ...wpRecentResults];
}

async function extractSearchQueriesFromBinarySource(
  ai: GoogleGenAI,
  modelId: string,
  sourceBlocks: ContentBlock[],
  headlineOrTopic: string
): Promise<string[]> {
  try {
    const promptBlock: ContentBlock = {
      type: 'text',
      text: [
        headlineOrTopic ? `Target topic/headline: ${headlineOrTopic}` : '',
        'Extract 6 concise search keywords or short phrases (1-3 words each) representing the main subjects, brands, locations, and themes in these source documents so we can search related articles for cross-linking.',
      ]
        .filter(Boolean)
        .join('\n'),
    };

    const interaction = await withTimeout(
      ai.interactions.create({
        model: modelId,
        input: [...sourceBlocks.slice(0, -1), promptBlock],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              queries: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['queries'],
          },
        },
      }),
      6000,
      null
    );

    if (interaction) {
      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as { queries?: string[] };
      if (Array.isArray(parsed.queries) && parsed.queries.length > 0) {
        return parsed.queries.map((q) => q.trim()).filter(Boolean).slice(0, 6);
      }
    }
  } catch {
    // Fallback below
  }
  return headlineOrTopic ? [headlineOrTopic] : ['lifestyle', 'technology', 'community', 'food'];
}

function collectReadableTextFromBlocks(sourceBlocks: ContentBlock[]): string[] {
  const texts: string[] = [];
  for (const block of sourceBlocks.slice(0, -1)) {
    if (block.type !== 'text') continue;
    const t = block.text.trim();
    if (
      t.startsWith('--- SOURCE PDF DOCUMENT:') ||
      t.startsWith('--- SOURCE IMAGE DOCUMENT:')
    ) {
      continue;
    }
    const stripped = t
      .replace(/^--- SOURCE FILE:[^\n]*\n/, '')
      .replace(/\n--- END OF [^\n]*$/, '')
      .trim();
    if (stripped.length > 0 && stripped !== '[Empty file]') {
      texts.push(stripped);
    }
  }
  return texts;
}

export async function searchSahafiunArticles(
  ai: GoogleGenAI,
  modelId: string,
  sourceBlocks: ContentBlock[],
  headlineOrTopic: string,
  options?: {
    checkLiveSite?: boolean;
    useBuiltInIndex?: boolean;
    customIndexFile?: { buffer: Buffer; originalname: string } | null;
    customLiveSiteUrl?: string;
    contextHintText?: string;
    fileNames?: string[];
  }
): Promise<SahafiunSearchOutcome> {
  const useBuiltIn = options?.useBuiltInIndex !== false && !options?.customIndexFile;
  const builtInStats = useBuiltIn ? getSahafiunIndexStats() : { loaded: false, articleCount: 0, fileName: '' };

  // 1. Extract keywords locally first (zero Gemini tokens) from text blocks, extraction digest, filenames, or headline
  const readableTexts = collectReadableTextFromBlocks(sourceBlocks);
  if (options?.contextHintText?.trim()) {
    readableTexts.push(options.contextHintText.trim());
  }
  if (Array.isArray(options?.fileNames) && options.fileNames.length > 0) {
    readableTexts.push(options.fileNames.join(' '));
  }
  let searchTerms = extractLocalSearchTerms(readableTexts, headlineOrTopic);

  // Only invoke Gemini for keyword extraction if uploaded docs are purely binary with no usable context, digest, or filename tokens
  if (searchTerms.length < 2) {
    const aiQueries = await extractSearchQueriesFromBinarySource(
      ai,
      modelId,
      sourceBlocks,
      headlineOrTopic
    );
    const expanded = aiQueries.flatMap((q) => q.split(/\s+/));
    searchTerms = Array.from(new Set([...aiQueries, ...expanded, ...searchTerms]));
  }

  // 2. Search uploaded custom source file OR built-in index (zero API tokens)
  let localResult: { matches: Array<{ title: string; url: string; snippet: string; score: number }>; strongMatchCount: number; totalIndexed: number } = {
    matches: [],
    strongMatchCount: 0,
    totalIndexed: 0,
  };
  let indexSourceLabel = 'None';

  if (options?.customIndexFile) {
    localResult = searchCustomCrossLinkBuffer(
      options.customIndexFile.buffer,
      options.customIndexFile.originalname,
      searchTerms,
      headlineOrTopic,
      14
    );
    indexSourceLabel = options.customIndexFile.originalname;
  } else if (useBuiltIn) {
    localResult = searchLocalSahafiunIndex(searchTerms, headlineOrTopic, 14);
    indexSourceLabel = 'Built-in llms-full.txt';
  }

  const localCandidates: SahafiunCandidate[] = localResult.matches.map((m) => ({
    title: m.title,
    url: m.url,
    snippet: m.snippet,
    source: 'local-index',
    siteHost: (() => {
      try {
        return cleanHostname(new URL(m.url).hostname);
      } catch {
        return undefined;
      }
    })(),
  }));

  // 3. Collect explicit live origins to check (sahafiun.com and/or user-supplied live site)
  const liveOriginsToCheck: Array<{ origin: string; host: string }> = [];

  if (options?.customLiveSiteUrl?.trim()) {
    const validatedCustom = await validatePublicHttpsUrl(
      options.customLiveSiteUrl.trim(),
      'Additional live site URL'
    );
    liveOriginsToCheck.push({ origin: validatedCustom.origin, host: validatedCustom.host });
  }

  const shouldCheckLiveSahafiun =
    Boolean(options?.checkLiveSite) ||
    (useBuiltIn && !options?.customLiveSiteUrl && localResult.strongMatchCount < 3);

  if (shouldCheckLiveSahafiun) {
    liveOriginsToCheck.push({ origin: 'https://sahafiun.com', host: 'sahafiun.com' });
  }

  let liveCandidates: SahafiunCandidate[] = [];
  if (liveOriginsToCheck.length > 0) {
    const liveQueries = searchTerms.slice(0, 4);
    liveCandidates = await withTimeout(
      Promise.all(
        liveOriginsToCheck.map((target) =>
          queryLiveOrigin(ai, modelId, target.origin, liveQueries, true)
        )
      ).then((arrays) => arrays.flat()),
      8000,
      []
    );
  }

  // 4. Deduplicate by normalized URL, keeping local-index matches prioritized at the top
  const byUrl = new Map<string, SahafiunCandidate>();
  const addCandidate = (c: SahafiunCandidate) => {
    const existing = byUrl.get(c.url);
    if (!existing) {
      byUrl.set(c.url, c);
    } else {
      byUrl.set(c.url, {
        title: existing.title.length >= c.title.length ? existing.title : c.title,
        url: existing.url,
        snippet: existing.snippet || c.snippet,
        category: existing.category || c.category,
        source: existing.source,
        siteHost: existing.siteHost || c.siteHost,
      });
    }
  };

  for (const c of [...localCandidates, ...liveCandidates]) {
    addCandidate(c);
  }

  const indexCount = options?.customIndexFile
    ? localResult.totalIndexed
    : builtInStats.articleCount;

  return {
    candidates: Array.from(byUrl.values()).slice(0, 22),
    localIndexCount: indexCount,
    localMatchCount: localCandidates.length,
    usedLiveSiteFallback: liveOriginsToCheck.length > 0,
    indexSourceLabel,
    checkedLiveSites: liveOriginsToCheck.map((t) => t.host),
  };
}
