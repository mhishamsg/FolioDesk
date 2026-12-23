import fs from 'fs';
import path from 'path';

export interface IndexedSahafiunArticle {
  title: string;
  url: string;
  slug: string;
  snippet: string;
  body: string;
  titleTokens: Set<string>;
  tokenFreq: Map<string, number>;
}

export interface LocalSahafiunMatch {
  title: string;
  url: string;
  snippet: string;
  score: number;
}

const INDEX_FILENAME = 'llms-full_d64ec618.txt';
const INDEX_FILE_PATH = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', INDEX_FILENAME);

const STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'also', 'am', 'an', 'and', 'any',
  'are', 'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both',
  'but', 'by', 'can', 'could', 'did', 'do', 'does', 'doing', 'down', 'during', 'each', 'few',
  'for', 'from', 'further', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers',
  'herself', 'him', 'himself', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its',
  'itself', 'just', 'like', 'may', 'me', 'more', 'most', 'my', 'myself', 'new', 'no', 'nor',
  'not', 'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'ourselves',
  'out', 'over', 'own', 'per', 's', 'same', 'she', 'should', 'so', 'some', 'such', 't', 'than',
  'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they',
  'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'we', 'were',
  'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with', 'would',
  'you', 'your', 'yours', 'yourself', 'yourselves', 'one', 'two', 'three', 'first', 'second',
  'across', 'including', 'source', 'file', 'document', 'prepare', 'analyze', 'singapore',
]);

let cachedArticles: IndexedSahafiunArticle[] | null = null;
let cachedDocFreq: Map<string, number> | null = null;

function decodeBasicEntities(text: string): string {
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
  return (text || '')
    .replace(
      /&quot;|&#8217;|&rsquo;|&#8216;|&lsquo;|&#8220;|&ldquo;|&#8221;|&rdquo;|&#8211;|&ndash;|&#8212;|&mdash;|&nbsp;|&amp;/g,
      (m) => entities[m] ?? m
    )
    .trim();
}

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

function cleanArticleMarkdown(rawBody: string): string {
  return rawBody
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // strip markdown images
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // unwrap markdown links to readable anchor text
    .replace(/https?:\/\/[^\s)]+/g, ' ') // drop raw tracking URLs
    .replace(/Photo Credit:[^\n]*/gi, ' ')
    .replace(/\(Size limit reached:[\s\S]*$/i, '')
    .replace(/\n---\s*$/g, '')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/[*_`>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSnippet(cleanedBody: string): string {
  if (!cleanedBody) return '';
  return cleanedBody.slice(0, 280).trim();
}

function normalizeArticleUrl(rawUrl: string): string | null {
  try {
    const u = new URL((rawUrl || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.hash = '';
    const cleanPath = u.pathname === '/' ? '/' : u.pathname.replace(/\/+$/, '') + '/';
    return `${u.origin}${cleanPath}${u.search}`;
  } catch {
    return null;
  }
}

interface RawArticleEntry {
  title: string;
  url: string;
  body: string;
}

function buildIndexedCorpus(entries: RawArticleEntry[]): {
  articles: IndexedSahafiunArticle[];
  docFreq: Map<string, number>;
} {
  const articles: IndexedSahafiunArticle[] = [];
  const docFreq = new Map<string, number>();
  const seenUrls = new Set<string>();

  for (const entry of entries.slice(0, 2500)) {
    const url = normalizeArticleUrl(entry.url);
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const title = decodeBasicEntities(entry.title || '');
    const cleanedBody = cleanArticleMarkdown(entry.body || '');
    if (!title && !cleanedBody) continue;

    const slug = url.replace(/^https?:\/\/[^/]+/, '').replace(/\//g, ' ').replace(/-/g, ' ');
    const effectiveTitle = title || slug.trim() || url;
    const titleTokens = new Set(tokenize(`${effectiveTitle} ${slug}`));
    const allTokens = [
      ...tokenize(effectiveTitle),
      ...tokenize(effectiveTitle),
      ...tokenize(cleanedBody),
    ];
    const tokenFreq = new Map<string, number>();

    for (const tok of allTokens) {
      tokenFreq.set(tok, (tokenFreq.get(tok) || 0) + 1);
    }

    for (const uniqueTok of tokenFreq.keys()) {
      docFreq.set(uniqueTok, (docFreq.get(uniqueTok) || 0) + 1);
    }

    articles.push({
      title: effectiveTitle,
      url,
      slug,
      snippet: buildSnippet(cleanedBody),
      body: cleanedBody.slice(0, 2400),
      titleTokens,
      tokenFreq,
    });
  }

  return { articles, docFreq };
}

function parseLlmsFullBlocks(rawText: string): RawArticleEntry[] {
  const headerRegex = /^#\s+([^\n]+)\n+URL:\s*(https?:\/\/[^\s]+)/gm;
  const matches = Array.from(rawText.matchAll(headerRegex));
  const entries: RawArticleEntry[] = [];

  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const next = matches[i + 1];
    const bodyStart = (current.index ?? 0) + current[0].length;
    const bodyEnd = next?.index ?? rawText.length;
    entries.push({
      title: current[1] || '',
      url: current[2] || '',
      body: rawText.slice(bodyStart, bodyEnd),
    });
  }

  return entries;
}

function titleFromUrlSlug(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const segments = u.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] || u.hostname;
    return last.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[-_]+/g, ' ').trim() || u.hostname;
  } catch {
    return rawUrl;
  }
}

export function parseCustomCrossLinkFile(
  buffer: Buffer,
  filename: string
): { articles: IndexedSahafiunArticle[]; docFreq: Map<string, number> } {
  const rawText = buffer.toString('utf-8').slice(0, 5 * 1024 * 1024);
  const ext = path.extname(filename || '').toLowerCase();
  const trimmed = rawText.trim();
  const entries: RawArticleEntry[] = [];

  // 1. JSON array or { articles / items }
  if (ext === '.json' || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
          ? ((parsed as Record<string, unknown>).articles ??
            (parsed as Record<string, unknown>).items ??
            (parsed as Record<string, unknown>).posts ??
            [])
          : [];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const url = String(rec.url ?? rec.link ?? rec.href ?? '').trim();
          const title = String(rec.title ?? rec.name ?? '').trim();
          const body = String(rec.snippet ?? rec.summary ?? rec.description ?? rec.content ?? '').trim();
          if (url) entries.push({ title: title || titleFromUrlSlug(url), url, body });
        }
      }
      if (entries.length > 0) return buildIndexedCorpus(entries);
    } catch {
      // Fall through to text parsers
    }
  }

  // 2. XML sitemap (<url><loc>...</loc></url>)
  if (ext === '.xml' || trimmed.includes('<urlset') || trimmed.includes('<loc>')) {
    const urlBlocks = trimmed.match(/<url>([\s\S]*?)<\/url>/gi) || [];
    if (urlBlocks.length > 0) {
      for (const blk of urlBlocks.slice(0, 2500)) {
        const locMatch = blk.match(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/i);
        if (!locMatch) continue;
        const titleMatch = blk.match(/<(?:news:)?title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/(?:news:)?title>/i);
        const url = locMatch[1].trim();
        entries.push({
          title: (titleMatch?.[1] || '').trim() || titleFromUrlSlug(url),
          url,
          body: '',
        });
      }
      if (entries.length > 0) return buildIndexedCorpus(entries);
    }
    const bareLocs = Array.from(trimmed.matchAll(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi));
    for (const m of bareLocs.slice(0, 2500)) {
      const url = m[1].trim();
      entries.push({ title: titleFromUrlSlug(url), url, body: '' });
    }
    if (entries.length > 0) return buildIndexedCorpus(entries);
  }

  // 3. llms-full.txt (# Title + URL: https://...)
  const llmsBlocks = parseLlmsFullBlocks(rawText);
  if (llmsBlocks.length > 0) {
    return buildIndexedCorpus(llmsBlocks);
  }

  // 4. CSV / TSV or Markdown links / plain URL lines
  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    const cleanLine = line.trim();
    if (!cleanLine || cleanLine.startsWith('#')) continue;

    // Markdown link [Title](https://...)
    const mdMatches = Array.from(cleanLine.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g));
    if (mdMatches.length > 0) {
      for (const m of mdMatches) {
        entries.push({ title: m[1].trim(), url: m[2].trim(), body: cleanLine });
      }
      continue;
    }

    // CSV/pipe separated or bare URL line
    const urlMatch = cleanLine.match(/https?:\/\/[^\s,"'<>]+/);
    if (urlMatch) {
      const url = urlMatch[0].replace(/[),.;]+$/, '');
      const titlePart = cleanLine
        .replace(urlMatch[0], ' ')
        .replace(/[,|\t;"]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      entries.push({
        title: titlePart.length >= 3 ? titlePart.slice(0, 180) : titleFromUrlSlug(url),
        url,
        body: titlePart,
      });
    }
  }

  return buildIndexedCorpus(entries);
}

function loadIndex(): { articles: IndexedSahafiunArticle[]; docFreq: Map<string, number> } {
  if (cachedArticles && cachedDocFreq) {
    return { articles: cachedArticles, docFreq: cachedDocFreq };
  }

  if (!fs.existsSync(INDEX_FILE_PATH)) {
    cachedArticles = [];
    cachedDocFreq = new Map();
    return { articles: cachedArticles, docFreq: cachedDocFreq };
  }

  const rawText = fs.readFileSync(INDEX_FILE_PATH, 'utf-8');
  const { articles, docFreq } = buildIndexedCorpus(parseLlmsFullBlocks(rawText));

  cachedArticles = articles;
  cachedDocFreq = docFreq;
  return { articles, docFreq };
}

export function getSahafiunIndexStats(): {
  loaded: boolean;
  articleCount: number;
  fileName: string;
} {
  const { articles } = loadIndex();
  return {
    loaded: articles.length > 0,
    articleCount: articles.length,
    fileName: INDEX_FILENAME,
  };
}

/**
 * Pure TypeScript keyword & topic extractor from uploaded text documents and optional headline.
 * Uses zero Gemini API tokens.
 */
export function extractLocalSearchTerms(sourceTexts: string[], headlineOrTopic: string): string[] {
  const combinedText = [headlineOrTopic, headlineOrTopic, ...sourceTexts]
    .filter(Boolean)
    .join('\n')
    .slice(0, 24000);

  const tokens = tokenize(combinedText);
  if (tokens.length === 0) return [];

  const freq = new Map<string, number>();
  for (const t of tokens) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }

  // Weight headline tokens extra strongly
  for (const ht of tokenize(headlineOrTopic)) {
    freq.set(ht, (freq.get(ht) || 0) + 6);
  }

  const ranked = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 22)
    .map(([word]) => word);

  return ranked;
}

const MAX_TERMS = 100;

function searchIndexedCorpus(
  articles: IndexedSahafiunArticle[],
  docFreq: Map<string, number>,
  terms: string[],
  headlineOrTopic = '',
  maxResults = 15
): {
  matches: LocalSahafiunMatch[];
  strongMatchCount: number;
  totalIndexed: number;
} {
  const N = articles.length;
  const safeInputTerms = Array.isArray(terms) ? terms.slice(0, MAX_TERMS) : [];
  if (N === 0 || safeInputTerms.length === 0) {
    return { matches: [], strongMatchCount: 0, totalIndexed: N };
  }

  const normalizedTerms = Array.from(
    new Set(
      [...safeInputTerms, ...tokenize(headlineOrTopic)]
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.toLowerCase().trim())
        .filter((t) => t.length >= 3 && !STOPWORDS.has(t))
    )
  ).slice(0, 26);

  const boundedTerms = Array.isArray(normalizedTerms)
    ? normalizedTerms.slice(0, MAX_TERMS)
    : [];

  if (boundedTerms.length === 0) {
    return { matches: [], strongMatchCount: 0, totalIndexed: N };
  }

  const headlineLower = headlineOrTopic.toLowerCase().trim();
  const scored: Array<{ article: IndexedSahafiunArticle; score: number; matchedUnique: number }> = [];

  for (const article of articles) {
    let score = 0;
    let matchedUnique = 0;
    let idx = 0;

    for (const term of boundedTerms) {
      const currentIdx = idx++;
      const tf = article.tokenFreq.get(term) || 0;
      const inTitle = article.titleTokens.has(term);

      if (tf === 0 && !inTitle) continue;
      matchedUnique++;

      const df = docFreq.get(term) || 1;
      const idf = Math.log((N + 1) / (df + 0.5)) + 0.35;
      // Earlier terms in boundedTerms represent higher-frequency source keywords
      const termImportance = currentIdx < 8 ? 1.35 : 1.0;

      if (inTitle) {
        score += 4.5 * idf * termImportance;
      }
      if (tf > 0) {
        score += Math.log1p(tf) * idf * termImportance;
      }
    }

    // Bonus for multi-term co-occurrence or direct phrase presence
    if (matchedUnique >= 3) {
      score *= 1 + Math.min(matchedUnique - 2, 6) * 0.14;
    }

    if (headlineLower.length >= 6 && article.title.toLowerCase().includes(headlineLower)) {
      score += 14;
    }

    if (score >= 4.0 && matchedUnique >= 2) {
      scored.push({ article, score, matchedUnique });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, maxResults);
  const strongMatchCount = top.filter((s) => s.score >= 8.5 && s.matchedUnique >= 3).length;

  return {
    matches: top.map((s) => ({
      title: s.article.title,
      url: s.article.url,
      snippet: s.article.snippet,
      score: Number(s.score.toFixed(2)),
    })),
    strongMatchCount,
    totalIndexed: N,
  };
}

/**
 * Searches the built-in in-memory llms-full.txt index without making any network or LLM calls.
 */
export function searchLocalSahafiunIndex(
  terms: string[],
  headlineOrTopic = '',
  maxResults = 15
): {
  matches: LocalSahafiunMatch[];
  strongMatchCount: number;
  totalIndexed: number;
} {
  const { articles, docFreq } = loadIndex();
  return searchIndexedCorpus(articles, docFreq, terms, headlineOrTopic, maxResults);
}

/**
 * Searches a user-uploaded custom cross-link index file in memory (per-request).
 */
export function searchCustomCrossLinkBuffer(
  buffer: Buffer,
  filename: string,
  terms: string[],
  headlineOrTopic = '',
  maxResults = 15
): {
  matches: LocalSahafiunMatch[];
  strongMatchCount: number;
  totalIndexed: number;
} {
  const { articles, docFreq } = parseCustomCrossLinkFile(buffer, filename);
  return searchIndexedCorpus(articles, docFreq, terms, headlineOrTopic, maxResults);
}
