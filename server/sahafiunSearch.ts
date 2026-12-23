import type { GoogleGenAI } from '@google/genai';
import {
  extractLocalSearchTerms,
  getSahafiunIndexStats,
  searchLocalSahafiunIndex,
} from './sahafiunIndex.ts';

export interface SahafiunCandidate {
  title: string;
  url: string;
  snippet: string;
  category?: string;
  source: 'local-index' | 'live-site';
}

export interface SahafiunSearchOutcome {
  candidates: SahafiunCandidate[];
  localIndexCount: number;
  localMatchCount: number;
  usedLiveSiteFallback: boolean;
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

function normalizeSahafiunUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'sahafiun.com' && host !== 'www.sahafiun.com') {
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
    return `https://sahafiun.com${p}/`;
  } catch {
    return null;
  }
}

async function resolveRedirectUrl(url: string): Promise<string> {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  const host = parsed?.hostname.toLowerCase() ?? '';
  const isSahafiun = host === 'sahafiun.com' || host.endsWith('.sahafiun.com');
  const isVertex =
    host === 'vertexaisearch.cloud.google.com' ||
    host.endsWith('.vertexaisearch.cloud.google.com');
  if (isSahafiun && !isVertex) {
    return url;
  }
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
    return url;
  }
  try {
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

async function fetchWordPressPosts(searchQuery?: string): Promise<SahafiunCandidate[]> {
  try {
    const url = new URL('https://sahafiun.com/wp-json/wp/v2/posts');
    url.searchParams.set('per_page', searchQuery ? '10' : '18');
    url.searchParams.set('_embed', '1');
    if (searchQuery) {
      url.searchParams.set('search', searchQuery);
    }

    const res = await fetch(url.toString(), {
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
      const normalized = post.link ? normalizeSahafiunUrl(post.link) : null;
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
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchSahafiunRssFeed(): Promise<SahafiunCandidate[]> {
  try {
    const res = await fetch('https://sahafiun.com/feed/', {
      signal: AbortSignal.timeout(3000),
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml',
        'User-Agent': 'FolioDesk/1.0',
      },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const itemMatches = xml.match(/<item>([\s\S]*?)<\/item>/gi) || [];
    const results: SahafiunCandidate[] = [];

    for (const itemXml of itemMatches.slice(0, 20)) {
      const titleMatch = itemXml.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
      const linkMatch = itemXml.match(/<link>([\s\S]*?)<\/link>/i);
      const descMatch = itemXml.match(
        /<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i
      );
      const catMatch = itemXml.match(/<category>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/category>/i);

      const normalized = linkMatch?.[1] ? normalizeSahafiunUrl(linkMatch[1].trim()) : null;
      const title = decodeHtmlEntities(titleMatch?.[1] || '');
      if (normalized && title) {
        results.push({
          title,
          url: normalized,
          snippet: decodeHtmlEntities(descMatch?.[1] || '').slice(0, 260),
          category: catMatch?.[1] ? decodeHtmlEntities(catMatch[1]) : undefined,
          source: 'live-site',
        });
      }
    }
    return results;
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
  queries: string[]
): Promise<SahafiunCandidate[]> {
  try {
    const queryList = queries.slice(0, 4).join(' | ');
    const prompt = [
      `Search site:sahafiun.com for published articles across ANY category (Food, Islamic Lifestyle, Faith, Community, Lifestyle, Travel, Technology, Culture, Reviews) that relate to any of these topics or keywords: ${queryList}.`,
      'List the most relevant sahafiun.com articles you find with their titles and brief summaries.',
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
        const finalUrl = await resolveRedirectUrl(item.url);
        const normalized = normalizeSahafiunUrl(finalUrl);
        if (!normalized) return null;
        return {
          title: decodeHtmlEntities(item.title || normalized),
          url: normalized,
          snippet: '',
          source: 'live-site',
        };
      })
    );

    return resolved.filter((x): x is SahafiunCandidate => x !== null);
  } catch {
    return [];
  }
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
        'Extract 6 concise search keywords or short phrases (1-3 words each) representing the main subjects, brands, locations, and themes in these source documents so we can search sahafiun.com across all categories.',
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
    contextHintText?: string;
    fileNames?: string[];
  }
): Promise<SahafiunSearchOutcome> {
  const indexStats = getSahafiunIndexStats();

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

  // 2. Search local llms-full.txt index first (instant, zero API tokens)
  const localResult = searchLocalSahafiunIndex(searchTerms, headlineOrTopic, 14);
  const localCandidates: SahafiunCandidate[] = localResult.matches.map((m) => ({
    title: m.title,
    url: m.url,
    snippet: m.snippet,
    source: 'local-index',
  }));

  // 3. Query live sahafiun.com only when needed (< 3 strong local matches or explicitly requested) with a strict total deadline
  const shouldSearchLiveSite =
    Boolean(options?.checkLiveSite) || localResult.strongMatchCount < 3;

  let liveCandidates: SahafiunCandidate[] = [];
  if (shouldSearchLiveSite) {
    const liveQueries = searchTerms.slice(0, 4);
    liveCandidates = await withTimeout(
      (async () => {
        const [wpSearchResults, wpRecentResults, rssResults] = await Promise.all([
          Promise.all(liveQueries.slice(0, 2).map((q) => fetchWordPressPosts(q))).then((arr) =>
            arr.flat()
          ),
          fetchWordPressPosts(),
          fetchSahafiunRssFeed(),
        ]);

        const combinedFast = [...wpSearchResults, ...rssResults, ...wpRecentResults];
        const needGrounding =
          Boolean(options?.checkLiveSite) ||
          (localCandidates.length === 0 && combinedFast.length === 0);

        const groundedResults = needGrounding
          ? await searchViaGeminiGrounding(ai, modelId, liveQueries)
          : [];

        return [...wpSearchResults, ...groundedResults, ...rssResults, ...wpRecentResults];
      })(),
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
      });
    }
  };

  for (const c of [...localCandidates, ...liveCandidates]) {
    addCandidate(c);
  }

  return {
    candidates: Array.from(byUrl.values()).slice(0, 22),
    localIndexCount: indexStats.articleCount,
    localMatchCount: localCandidates.length,
    usedLiveSiteFallback: shouldSearchLiveSite,
  };
}
