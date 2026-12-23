import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { loadAllBlogRules, getBlogRuleById } from './server/rulesLoader.ts';
import {
  buildMergedDataPdf,
  inspectUploadedFile,
  mergeDocumentsToPdf,
  type UploadedDocInput,
} from './server/pdfUtils.ts';
import { getSahafiunIndexStats } from './server/sahafiunIndex.ts';
import { requireFirebaseAuth } from './server/firebaseAuth.ts';
import {
  searchSahafiunArticles,
  type SahafiunCandidate,
  type SahafiunSearchOutcome,
} from './server/sahafiunSearch.ts';
import { UnsafeUrlError, validatePublicHttpsUrl } from './server/urlSafety.ts';
import {
  WordPressError,
  decryptApplicationPassword,
  encryptApplicationPassword,
  pushBlogDraftToWordPress,
  validateAndNormalizeWpSiteUrl,
  verifyWordPressConnection,
} from './server/wordpressService.ts';
import {
  PublishingError,
  decryptIntegrationSecret,
  encryptIntegrationSecret,
  executeDryRunPublish,
  executeLivePublish,
  getPublisherAdapter,
  isSupportedPlatform,
  normalizeBlogToPublishPayload,
  previewPublisherRequest,
} from './server/publishers/index.ts';
import type {
  BlogCategoryId,
  ExtractionResult,
  GeneratedBlog,
  GeneratedReport,
  PublishingIntegrationRecord,
  PublishingPlatformConfig,
  PublishPostStatus,
  ReportStyle,
  SahafiunReference,
  SimulatedErrorMode,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = 'gemini-helium';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file (free-tier memory safe)
const MAX_FILES_PER_RUN = 15;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_RUN,
  },
});

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'image'; mime_type: string; data: string };

async function buildGeminiInputBlocks(
  files: UploadedDocInput[],
  promptText: string
): Promise<ContentBlock[]> {
  const blocks: ContentBlock[] = [];

  for (const file of files) {
    const inspected = await inspectUploadedFile(file);
    if (inspected.isPdf) {
      blocks.push({
        type: 'text',
        text: `--- SOURCE PDF DOCUMENT: ${file.originalname} ---`,
      });
      blocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: file.buffer.toString('base64'),
      });
    } else if (inspected.isImage) {
      blocks.push({
        type: 'text',
        text: `--- SOURCE IMAGE DOCUMENT: ${file.originalname} ---`,
      });
      blocks.push({
        type: 'image',
        mime_type: inspected.mimeType,
        data: file.buffer.toString('base64'),
      });
    } else {
      blocks.push({
        type: 'text',
        text: `--- SOURCE FILE: ${file.originalname} (${inspected.ext.toUpperCase()}) ---\n${inspected.extractedText || '[Empty file]'}\n--- END OF ${file.originalname} ---`,
      });
    }
  }

  blocks.push({ type: 'text', text: promptText });
  return blocks;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message:
        'Gemini API key is missing or invalid. Please check your key in the Settings > Secrets panel.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini API rate limit or quota reached. Please wait briefly or check your Settings > Secrets panel.',
    };
  }
  if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    return {
      status: 404,
      message: `Requested Gemini model (${MODEL_ID}) was not found.`,
    };
  }
  return { status: 500, message: msg || 'Unexpected server error during processing.' };
}

function stripEmDashes(text: string): string {
  return (text || '').replace(/\s*\u2014\s*/g, '; ');
}

function cleanWordPressHtml(html: string): string {
  return stripEmDashes(html)
    .replace(/^```html\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/<\/?(html|head|body)[^>]*>/gi, '')
    .trim();
}

function stripEmojis(text: string): string {
  return text.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '').replace(/\s{2,}/g, ' ').trim();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '50mb' }));

  const inspectLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const extractLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const reportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const pdfExportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const pdfMergeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const blogLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const spaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const wpConnectLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const wpPublishLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const publishingConnectLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });
  const publishingDispatchLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 45,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/blog-rules', (_req: Request, res: Response) => {
    try {
      const rules = loadAllBlogRules();
      res.json({ rules });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/sahafiun/status', (_req: Request, res: Response) => {
    try {
      const stats = getSahafiunIndexStats();
      res.json(stats);
    } catch (err) {
      res.status(500).json({
        loaded: false,
        articleCount: 0,
        error: err instanceof Error ? err.message : 'Unable to read Sahafiun index.',
      });
    }
  });

  const TERMS_CANONICAL_URL = 'https://sahafiun.com/terms-conditions/#part-c-research-tool';
  let cachedTermsPayload: {
    fetchedAt: number;
    url: string;
    title: string;
    partCHtml: string;
    fullHtml: string;
  } | null = null;

  app.get('/api/legal/terms', async (_req: Request, res: Response) => {
    const now = Date.now();
    if (cachedTermsPayload && now - cachedTermsPayload.fetchedAt < 15 * 60 * 1000) {
      res.json(cachedTermsPayload);
      return;
    }

    const absolutizeLinks = (rawHtml: string) =>
      rawHtml.replace(/href="\/([^"]*)"/gi, 'href="https://sahafiun.com/$1"');

    try {
      const wpRes = await fetch(
        'https://sahafiun.com/wp-json/wp/v2/pages?slug=terms-conditions',
        {
          signal: AbortSignal.timeout(6000),
          headers: { Accept: 'application/json', 'User-Agent': 'FolioDesk/1.0' },
        }
      );

      if (wpRes.ok) {
        const pages = (await wpRes.json()) as Array<{
          title?: { rendered?: string };
          content?: { rendered?: string };
        }>;
        const rendered = pages?.[0]?.content?.rendered || '';
        if (rendered) {
          const fullHtml = absolutizeLinks(rendered);
          const partCMatch = fullHtml.match(/<h[23][^>]*id=["']part-c-research-tool["'][^>]*>/i);
          const partCHtml =
            partCMatch && typeof partCMatch.index === 'number'
              ? fullHtml.slice(partCMatch.index)
              : fullHtml;

          cachedTermsPayload = {
            fetchedAt: now,
            url: TERMS_CANONICAL_URL,
            title: 'Part C – Research Tool (FolioDesk) Terms & Conditions',
            partCHtml,
            fullHtml,
          };
          res.json(cachedTermsPayload);
          return;
        }
      }
    } catch {
      // Fallback handled below
    }

    res.json({
      fetchedAt: now,
      url: TERMS_CANONICAL_URL,
      title: 'Part C – Research Tool (FolioDesk) Terms & Conditions',
      partCHtml: '',
      fullHtml: '',
    });
  });

  app.post(
    '/api/files/inspect',
    inspectLimiter,
    requireFirebaseAuth,
    upload.array('files', MAX_FILES_PER_RUN),
    async (req: Request, res: Response) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      const inspected = await Promise.all(
        files.map((f) =>
          inspectUploadedFile({
            originalname: f.originalname,
            mimetype: f.mimetype,
            buffer: f.buffer,
            size: f.size,
          })
        )
      );
      res.json({ files: inspected });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to inspect files.' });
    }
  });

  // 1. Extract Relevant Data across all uploaded files
  app.post(
    '/api/tasks/extract',
    extractLimiter,
    requireFirebaseAuth,
    upload.array('files', MAX_FILES_PER_RUN),
    async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(403).json({
          error: 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
        });
        return;
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Please upload at least one file to extract data.' });
        return;
      }

      const extractionFocus = String(req.body.extractionFocus || '').trim();
      const prompt = [
        'Analyze all provided documents carefully and extract structured, verifiable data.',
        extractionFocus
          ? `Prioritize extracting information related to: ${extractionFocus}`
          : 'Extract all key facts, dates, figures, metrics, named entities (people, organizations, locations), direct quotes with speaker/role attribution, and core claims.',
        'For mergedRecords, consolidate overlapping or complementary fields across the uploaded documents, listing every contributing source filename.',
        'Do not invent any data not present in the uploaded files.',
      ].join('\n');

      const inputBlocks = await buildGeminiInputBlocks(
        files.map((f) => ({
          originalname: f.originalname,
          mimetype: f.mimetype,
          buffer: f.buffer,
          size: f.size,
        })),
        prompt
      );

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are a meticulous document analyst. Extract strictly grounded facts, verbatim quotes, entities, and cross-document merged records in valid JSON.',
        input: inputBlocks,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              documents: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    fileName: { type: 'string' },
                    fileType: { type: 'string' },
                    summary: { type: 'string' },
                    keyPoints: { type: 'array', items: { type: 'string' } },
                    detectedQuotes: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          speaker: { type: 'string' },
                          role: { type: 'string' },
                          quote: { type: 'string' },
                        },
                        required: ['speaker', 'quote'],
                      },
                    },
                  },
                  required: ['fileName', 'fileType', 'summary', 'keyPoints', 'detectedQuotes'],
                },
              },
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    sourceFile: { type: 'string' },
                    category: { type: 'string' },
                    label: { type: 'string' },
                    value: { type: 'string' },
                    context: { type: 'string' },
                  },
                  required: ['id', 'sourceFile', 'category', 'label', 'value', 'context'],
                },
              },
              mergedRecords: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    field: { type: 'string' },
                    consolidatedValue: { type: 'string' },
                    sources: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['field', 'consolidatedValue', 'sources'],
                },
              },
            },
            required: ['documents', 'items', 'mergedRecords'],
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawJson) as ExtractionResult;
      res.json({ extractionResult: parsed });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Generate Report from Extracted Data
  app.post('/api/tasks/report', reportLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(403).json({
          error: 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
        });
        return;
      }

      const { extractionResult, reportStyle = 'executive', customInstructions = '' } = req.body as {
        extractionResult?: ExtractionResult;
        reportStyle?: ReportStyle;
        customInstructions?: string;
      };

      if (!extractionResult || !extractionResult.items) {
        res.status(400).json({ error: 'Extracted data is required to generate a report.' });
        return;
      }

      const styleGuide =
        reportStyle === 'analytical'
          ? 'Produce a detailed analytical breakdown with deep thematic sections, patterns, and verifiable evidence.'
          : reportStyle === 'comparison'
            ? 'Structure the report as a cross-document comparison highlighting alignments, differences, and consolidated takeaways.'
            : 'Produce a crisp executive briefing prioritizing high-impact findings, key numbers, and strategic takeaways.';

      const prompt = [
        `Report Style: ${reportStyle} — ${styleGuide}`,
        customInstructions ? `Additional Focus: ${customInstructions}` : '',
        'Strictly base every claim, figure, and quote on the extracted JSON below. Do not invent external facts.',
        JSON.stringify(extractionResult, null, 2),
      ]
        .filter(Boolean)
        .join('\n\n');

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are a senior research analyst. Write clear, grounded, professional reports synthesized strictly from extracted document data.',
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              executiveSummary: { type: 'string' },
              reportStyle: { type: 'string' },
              sections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    heading: { type: 'string' },
                    content: { type: 'string' },
                    bullets: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['heading', 'content', 'bullets'],
                },
              },
              keyTakeaways: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'executiveSummary', 'reportStyle', 'sections', 'keyTakeaways'],
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawJson) as GeneratedReport;
      parsed.reportStyle = reportStyle;
      res.json({ report: parsed });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Merge Data & Export to PDF
  app.post('/api/pdf/export-data', pdfExportLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const { title, sourceFiles, extractionResult, report } = req.body as {
        title?: string;
        sourceFiles?: string[];
        extractionResult?: ExtractionResult | null;
        report?: GeneratedReport | null;
      };

      if (!extractionResult && !report) {
        res.status(400).json({ error: 'No extracted data or report available to export.' });
        return;
      }

      const pdfBytes = await buildMergedDataPdf({
        title: title || report?.title || 'Merged Document Data & Report',
        sourceFiles: sourceFiles || [],
        extractionResult,
        report,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="merged-data-report.pdf"');
      res.send(Buffer.from(pdfBytes));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build merged data PDF.',
      });
    }
  });

  // 4. Merge PDFs & Combine Multiple Documents into a Single PDF
  app.post(
    '/api/pdf/merge',
    pdfMergeLimiter,
    requireFirebaseAuth,
    upload.array('files', MAX_FILES_PER_RUN),
    async (req: Request, res: Response) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Please upload at least one document to merge.' });
        return;
      }

      const includeCover = req.body.includeCover === 'true';
      const includeDividers = req.body.includeDividers === 'true';
      let pageRanges: string[] = [];
      if (req.body.pageRanges) {
        try {
          pageRanges = JSON.parse(String(req.body.pageRanges));
        } catch {
          pageRanges = [];
        }
      }

      const result = await mergeDocumentsToPdf(
        files.map((f) => ({
          originalname: f.originalname,
          mimetype: f.mimetype,
          buffer: f.buffer,
          size: f.size,
        })),
        { includeCover, includeDividers, pageRanges }
      );

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="combined-documents.pdf"');
      res.setHeader('X-Total-Pages', String(result.totalPages));
      res.setHeader('X-File-Breakdown', JSON.stringify(result.fileBreakdown));
      res.send(Buffer.from(result.pdfBytes));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to merge PDFs and documents.',
      });
    }
  });

  // 5. Create Blog Article using the uploaded category Markdown rules
  app.post(
    '/api/tasks/blog',
    blogLimiter,
    requireFirebaseAuth,
    upload.fields([
      { name: 'files', maxCount: MAX_FILES_PER_RUN },
      { name: 'crossLinkFile', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(403).json({
          error: 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
        });
        return;
      }

      const uploadedMap = (req.files as {
        files?: Express.Multer.File[];
        crossLinkFile?: Express.Multer.File[];
      }) || {};
      const files = uploadedMap.files || [];
      const crossLinkUpload = uploadedMap.crossLinkFile?.[0] || null;
      if (files.length === 0) {
        res.status(400).json({ error: 'Please upload source material to generate a blog article.' });
        return;
      }

      const category = (req.body.category || 'food') as BlogCategoryId;
      const headlineOrTopic = String(req.body.headlineOrTopic || '').trim();
      const extraInstructions = String(req.body.extraInstructions || '').trim();
      const extractionContext = String(req.body.extractionContext || '').trim().slice(0, 10000);
      const searchSahafiun = req.body.searchSahafiun !== 'false';
      const useBuiltInIndex = req.body.useBuiltInIndex !== 'false';
      const checkLiveSite = req.body.checkLiveSite === 'true';
      const checkCustomLiveSite = req.body.checkCustomLiveSite === 'true';
      const rawCustomLiveSiteUrl = String(req.body.customLiveSiteUrl || '').trim();
      const ruleSet = getBlogRuleById(category);

      let validatedCustomLiveSiteUrl: string | undefined;
      if (searchSahafiun && checkCustomLiveSite) {
        if (!rawCustomLiveSiteUrl) {
          res.status(400).json({ error: 'Please enter the additional live site URL to check.' });
          return;
        }
        try {
          const validated = await validatePublicHttpsUrl(
            rawCustomLiveSiteUrl,
            'Additional live site URL'
          );
          validatedCustomLiveSiteUrl = validated.origin;
        } catch (urlErr) {
          if (urlErr instanceof UnsafeUrlError) {
            res.status(urlErr.status).json({ error: urlErr.message });
            return;
          }
          throw urlErr;
        }
      }

      const isTechSeo = category === 'tech_seo';

      const baseBlocks = await buildGeminiInputBlocks(
        files.map((f) => ({
          originalname: f.originalname,
          mimetype: f.mimetype,
          buffer: f.buffer,
          size: f.size,
        })),
        'Prepare to analyze these source files.'
      );

      let sahafiunOutcome: SahafiunSearchOutcome = {
        candidates: [],
        localIndexCount: 0,
        localMatchCount: 0,
        usedLiveSiteFallback: false,
        indexSourceLabel: 'None',
        checkedLiveSites: [],
      };
      let sahafiunCandidates: SahafiunCandidate[] = [];
      if (searchSahafiun) {
        sahafiunOutcome = await searchSahafiunArticles(
          ai,
          MODEL_ID,
          baseBlocks,
          headlineOrTopic,
          {
            checkLiveSite,
            useBuiltInIndex,
            customIndexFile: crossLinkUpload
              ? {
                  buffer: crossLinkUpload.buffer,
                  originalname: crossLinkUpload.originalname,
                }
              : null,
            customLiveSiteUrl: validatedCustomLiveSiteUrl,
            contextHintText: extractionContext,
            fileNames: files.map((f) => f.originalname),
          }
        );
        sahafiunCandidates = sahafiunOutcome.candidates;
      }

      const candidateContext =
        sahafiunCandidates.length > 0
          ? [
              'VERIFIED RELATED ARTICLES AVAILABLE FOR CROSS-LINKING:',
              ...sahafiunCandidates.map(
                (c, idx) =>
                  `${idx + 1}. Title: "${c.title}" | URL: ${c.url}${c.category ? ` | Category: ${c.category}` : ''}${c.snippet ? ` | Summary: ${c.snippet}` : ''}`
              ),
              '',
              'CROSS-LINKING REQUIREMENT:',
              '- Check the verified articles above across all listed categories and domains.',
              '- If one or more articles are genuinely relevant or topically connected to the source material, naturally hyperlink them inside <p> tags in blogBodyHtml using clean anchor tags: <a href="EXACT_URL" target="_blank" rel="noopener noreferrer">descriptive anchor text</a>.',
              '- NEVER invent, alter, or guess any URL; only use exact URLs from the verified list above.',
              '- Do not invent extra claims from the linked articles beyond brief natural editorial anchor phrasing (for example, "as previously covered in our look at ...").',
              '- If none of the articles above are genuinely relevant, do not force any link.',
              isTechSeo
                ? ''
                : '- In the Verification section, explicitly list any hyperlinked external/cross-linked articles included as editorial links.',
            ]
              .filter(Boolean)
              .join('\n')
          : searchSahafiun
            ? 'No verified matching cross-link articles were retrieved for this topic. Do not invent or include external cross-links.'
            : '';

      const promptLines = [
        `Category: ${ruleSet.label}`,
        headlineOrTopic
          ? isTechSeo
            ? `Exact Headline / Topic for <h1>: ${headlineOrTopic}`
            : `Suggested Angle / Focus: ${headlineOrTopic}`
          : '',
        extraInstructions ? `Additional Editor Notes: ${extraInstructions}` : '',
        extractionContext
          ? `PRE-EXTRACTED DOCUMENT DIGEST (verified from earlier step — also cross-check original files for exact wording):\n${extractionContext}`
          : '',
        'Follow every single rule in your system instruction strictly.',
        'Do not use any em dash (—) anywhere in the title, excerpt, body, social post, hashtags, or verification.',
        'Output clean semantic HTML inside blogBodyHtml without <html>, <head>, <body>, or markdown code fences.',
        candidateContext,
      ].filter(Boolean);

      const inputBlocks = [...baseBlocks.slice(0, -1), { type: 'text' as const, text: promptLines.join('\n\n') }];

      const systemInstruction = `${ruleSet.content}\n\nCRITICAL JSON OUTPUT REMINDER: Return the required deliverables in the structured JSON schema provided, strictly obeying all formatting, character limit, grounding, quote, and punctuation rules above.`;

      const schema = isTechSeo
        ? {
            type: 'object',
            properties: {
              wordpressExcerpt: {
                type: 'string',
                description: 'Plain text summary around 140-160 characters.',
              },
              blogBodyHtml: {
                type: 'string',
                description:
                  'Clean semantic HTML starting with <h1>, followed by <h2> Direct Answer (40-60 words), three topic-specific <h2> sections, and three <h3> + <p> Q&A pairs at the end with NO FAQ heading.',
              },
              socialMediaPost: {
                type: 'string',
                description: 'Plain text, maximum 160 characters, strictly zero emojis.',
              },
              hashtags: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 3 suitable hashtags in plain text.',
              },
            },
            required: ['wordpressExcerpt', 'blogBodyHtml', 'socialMediaPost', 'hashtags'],
          }
        : {
            type: 'object',
            properties: {
              blogTitle: {
                type: 'string',
                description: 'Engaging blog title in plain text only, zero HTML tags.',
              },
              wordpressExcerpt: {
                type: 'string',
                description: 'Concise summary around 140-160 characters.',
              },
              blogBodyHtml: {
                type: 'string',
                description:
                  'Main post formatted exclusively in clean HTML tags (<h2>, <h3>, <p>, <ul>, <li>, <blockquote>, <strong>) without <html>, <head>, or <body>.',
              },
              socialMediaPost: {
                type: 'string',
                description: 'One social media post capped at 400 characters.',
              },
              verification: {
                type: 'string',
                description:
                  'Verification section listing any info not verbatim/paraphrased from the original source, or explicitly stating all details are strictly sourced.',
              },
            },
            required: [
              'blogTitle',
              'wordpressExcerpt',
              'blogBodyHtml',
              'socialMediaPost',
              'verification',
            ],
          };

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        system_instruction: systemInstruction,
        input: inputBlocks,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'The AI returned an incomplete blog response. Please try generating the blog post again.',
        });
        return;
      }

      const cleanedBodyHtml = cleanWordPressHtml(String(parsed.blogBodyHtml || ''));

      const relatedArticles: SahafiunReference[] = sahafiunCandidates.map((c) => {
        const bareUrl = c.url.replace(/\/+$/, '');
        const isLinked =
          cleanedBodyHtml.includes(c.url) || cleanedBodyHtml.includes(bareUrl);
        return {
          title: c.title,
          url: c.url,
          snippet: c.snippet || undefined,
          category: c.category,
          source: c.source,
          siteHost: c.siteHost,
          linkedInArticle: isLinked,
        };
      });

      // Keep linked articles first, followed by up to 6 additional found candidates for editorial review
      const sortedRelated = [
        ...relatedArticles.filter((a) => a.linkedInArticle),
        ...relatedArticles.filter((a) => !a.linkedInArticle).slice(0, 6),
      ];

      const blog: GeneratedBlog = {
        category,
        categoryLabel: ruleSet.label,
        ruleFile: ruleSet.filename,
        blogTitle:
          typeof parsed.blogTitle === 'string'
            ? stripEmDashes(parsed.blogTitle).replace(/[<>]/g, '').trim()
            : undefined,
        wordpressExcerpt: stripEmDashes(String(parsed.wordpressExcerpt || '')).trim(),
        blogBodyHtml: cleanedBodyHtml,
        socialMediaPost: isTechSeo
          ? stripEmojis(stripEmDashes(String(parsed.socialMediaPost || ''))).slice(0, 160)
          : stripEmDashes(String(parsed.socialMediaPost || '')).slice(0, 400),
        hashtags: Array.isArray(parsed.hashtags)
          ? parsed.hashtags.map((h) => stripEmDashes(String(h)).trim()).slice(0, 3)
          : undefined,
        verification:
          typeof parsed.verification === 'string'
            ? stripEmDashes(parsed.verification).trim()
            : undefined,
        sahafiunSearchPerformed: searchSahafiun,
        localIndexCount: sahafiunOutcome.localIndexCount,
        usedLiveSiteFallback: sahafiunOutcome.usedLiveSiteFallback,
        crossLinkSourceLabel: sahafiunOutcome.indexSourceLabel,
        checkedLiveSites: sahafiunOutcome.checkedLiveSites,
        relatedArticles: sortedRelated,
      };

      res.json({ blog });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Verify WordPress Application Password & return AES-256-GCM encrypted credential envelope
  app.post('/api/wordpress/connect', wpConnectLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const uid = req.firebaseUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = req.body as {
        siteUrl?: string;
        wpUsername?: string;
        applicationPassword?: string;
      };
      const wpUsername = String(body.wpUsername || '').trim();
      const applicationPassword = String(body.applicationPassword || '').trim();

      if (!wpUsername || wpUsername.length > 120) {
        res.status(400).json({ error: 'Please enter a valid WordPress username (max 120 characters).' });
        return;
      }
      if (!applicationPassword || applicationPassword.length > 256) {
        res.status(400).json({ error: 'Please enter a valid WordPress Application Password.' });
        return;
      }

      const { siteUrl, siteHost } = await validateAndNormalizeWpSiteUrl(String(body.siteUrl || ''));
      const verified = await verifyWordPressConnection({
        siteUrl,
        wpUsername,
        applicationPassword,
      });
      const envelope = encryptApplicationPassword({
        userId: uid,
        siteUrl,
        siteHost,
        wpUsername,
        applicationPassword,
      });

      res.json({
        verified: true,
        wpDisplayName: verified.wpDisplayName,
        wpUserId: verified.wpUserId,
        envelope,
      });
    } catch (err) {
      if (err instanceof WordPressError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to verify WordPress connection.',
      });
    }
  });

  // 7. Decrypt user's WordPress credential envelope and push blog article as a Draft post
  app.post('/api/wordpress/publish-draft', wpPublishLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const uid = req.firebaseUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = req.body as {
        integration?: {
          siteUrl?: string;
          siteHost?: string;
          wpUsername?: string;
          encryptedPassword?: string;
          iv?: string;
          authTag?: string;
          keyVersion?: string;
        };
        blog?: GeneratedBlog;
      };

      const integ = body.integration;
      const blog = body.blog;
      if (
        !integ ||
        !integ.siteUrl ||
        !integ.siteHost ||
        !integ.wpUsername ||
        !integ.encryptedPassword ||
        !integ.iv ||
        !integ.authTag ||
        !integ.keyVersion
      ) {
        res.status(400).json({ error: 'Missing encrypted WordPress connection details.' });
        return;
      }

      if (!blog || !blog.blogBodyHtml) {
        res.status(400).json({ error: 'Blog content is required to create a WordPress draft.' });
        return;
      }

      const { siteUrl, siteHost } = await validateAndNormalizeWpSiteUrl(integ.siteUrl);
      if (siteHost !== String(integ.siteHost).toLowerCase()) {
        res.status(400).json({ error: 'WordPress integration host mismatch.' });
        return;
      }

      const applicationPassword = decryptApplicationPassword({
        userId: uid,
        siteHost,
        encryptedPassword: String(integ.encryptedPassword),
        iv: String(integ.iv),
        authTag: String(integ.authTag),
        keyVersion: String(integ.keyVersion),
      });

      const wordpressSync = await pushBlogDraftToWordPress({
        siteUrl,
        wpUsername: String(integ.wpUsername).trim(),
        applicationPassword,
        blog,
      });

      res.json({ wordpressSync });
    } catch (err) {
      if (err instanceof WordPressError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to push draft to WordPress.',
      });
    }
  });

  // 8. Unified Multi-Platform Publishing: Verify & encrypt credentials (supports Dry Run / Sandbox save)
  app.post('/api/publishing/connect', publishingConnectLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const uid = req.firebaseUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = req.body as {
        platform?: string;
        siteUrl?: string;
        accountLabel?: string;
        secret?: string;
        config?: PublishingPlatformConfig;
        dryRun?: boolean;
      };

      const platformRaw = String(body.platform || '').trim().toLowerCase();
      if (!isSupportedPlatform(platformRaw)) {
        res.status(400).json({ error: 'Unsupported publishing platform.' });
        return;
      }

      const dryRun = Boolean(body.dryRun);
      const rawSecret = String(body.secret || '').trim();
      if (!dryRun && (!rawSecret || rawSecret.length > 512)) {
        res.status(400).json({ error: 'Please enter a valid API key or credential (max 512 characters).' });
        return;
      }

      const secretToUse =
        rawSecret ||
        (platformRaw === 'ghost'
          ? 'dryrun_key_id:0123456789abcdef0123456789abcdef'
          : 'dryrun-sandbox-token');

      const adapter = getPublisherAdapter(platformRaw);
      const normalized = await adapter.normalizeConnection({
        platform: platformRaw,
        siteUrl: body.siteUrl,
        accountLabel: body.accountLabel,
        secret: secretToUse,
        config: body.config,
        dryRun,
      });

      let finalAccountLabel = normalized.accountLabel;
      let finalSiteUrl = normalized.siteUrl;
      let finalSiteHost = normalized.siteHost;

      if (!dryRun) {
        const verified = await adapter.verifyConnection({
          platform: platformRaw,
          siteUrl: normalized.siteUrl,
          siteHost: normalized.siteHost,
          accountLabel: normalized.accountLabel,
          secret: secretToUse,
          config: normalized.config,
        });
        finalAccountLabel = verified.accountLabel;
        finalSiteUrl = verified.siteUrl;
        finalSiteHost = verified.siteHost;
      }

      const envelope = encryptIntegrationSecret({
        userId: uid,
        platform: platformRaw,
        siteUrl: finalSiteUrl,
        siteHost: finalSiteHost,
        accountLabel: finalAccountLabel,
        secret: secretToUse,
      });

      res.json({
        verified: !dryRun,
        dryRun,
        accountLabel: finalAccountLabel,
        config: normalized.config,
        envelope,
      });
    } catch (err) {
      if (err instanceof PublishingError || err instanceof WordPressError || err instanceof UnsafeUrlError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to verify publishing platform connection.',
      });
    }
  });

  // 9. Unified Multi-Platform Publishing: Build & inspect exact masked request payload (no external call)
  app.post('/api/publishing/preview', publishingDispatchLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const uid = req.firebaseUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = req.body as {
        platform?: string;
        siteUrl?: string;
        accountLabel?: string;
        secret?: string;
        config?: PublishingPlatformConfig;
        integration?: Partial<PublishingIntegrationRecord>;
        blog?: GeneratedBlog;
        payloadOverrides?: {
          status?: PublishPostStatus;
          slug?: string;
          featuredImageUrl?: string;
        };
      };

      const platformRaw = String(body.platform || body.integration?.platform || '').trim().toLowerCase();
      if (!isSupportedPlatform(platformRaw)) {
        res.status(400).json({ error: 'Unsupported publishing platform.' });
        return;
      }

      const adapter = getPublisherAdapter(platformRaw);
      let resolvedSecret = String(body.secret || '').trim();
      const integ = body.integration;

      if (!resolvedSecret && integ && (integ.encryptedSecret || integ.encryptedPassword)) {
        if (!integ.siteHost || !integ.iv || !integ.authTag || !integ.keyVersion) {
          res.status(400).json({ error: 'Incomplete encrypted integration details.' });
          return;
        }
        resolvedSecret = decryptIntegrationSecret({
          userId: uid,
          platform: platformRaw,
          siteHost: String(integ.siteHost),
          encryptedSecret: String(integ.encryptedSecret || integ.encryptedPassword),
          iv: String(integ.iv),
          authTag: String(integ.authTag),
          keyVersion: String(integ.keyVersion),
        });
      }

      if (!resolvedSecret) {
        resolvedSecret =
          platformRaw === 'ghost'
            ? 'preview_key_id:0123456789abcdef0123456789abcdef'
            : 'preview-sample-token-1234';
      }

      const normalized = await adapter.normalizeConnection({
        platform: platformRaw,
        siteUrl: body.siteUrl || integ?.siteUrl,
        accountLabel: body.accountLabel || integ?.accountLabel || integ?.wpUsername || 'preview-user',
        secret: resolvedSecret,
        config: body.config || integ?.config,
        dryRun: true,
      });

      const sampleBlog: GeneratedBlog = body.blog && body.blog.blogBodyHtml
        ? body.blog
        : {
            category: 'tech_seo',
            categoryLabel: 'Technology & AI (SEO + AEO)',
            ruleFile: 'tech_seo.md',
            blogTitle: 'Sample Editorial Post Preview from FolioDesk',
            wordpressExcerpt: 'A concise 150-character editorial excerpt verifying payload formatting, headings, tags, and featured image URL before live publishing.',
            blogBodyHtml: '<h2>Direct Answer</h2><p>This preview confirms how FolioDesk formats clean semantic HTML, Markdown, slugs, and tags for your connected publishing platform.</p><h2>Key Highlights</h2><ul><li>Verified payload structure</li><li>Masked credentials in inspector</li></ul>',
            socialMediaPost: 'Previewing multi-platform blog publishing with FolioDesk.',
            hashtags: ['#FolioDesk', '#Publishing', '#Workflow'],
          };

      const payload = normalizeBlogToPublishPayload(sampleBlog, body.payloadOverrides);
      const inspection = await previewPublisherRequest(
        {
          platform: platformRaw,
          siteUrl: normalized.siteUrl,
          siteHost: normalized.siteHost,
          accountLabel: normalized.accountLabel,
          secret: resolvedSecret,
          config: normalized.config || body.config || integ?.config,
        },
        payload
      );

      res.json({ inspection });
    } catch (err) {
      if (err instanceof PublishingError || err instanceof UnsafeUrlError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate API payload preview.',
      });
    }
  });

  // 10. Unified Multi-Platform Publishing: Dispatch live OR Dry Run / Sandbox simulated publish
  app.post('/api/publishing/publish', publishingDispatchLimiter, requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const uid = req.firebaseUser?.uid;
      if (!uid) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const body = req.body as {
        integration?: Partial<PublishingIntegrationRecord>;
        blog?: GeneratedBlog;
        payloadOverrides?: {
          status?: PublishPostStatus;
          slug?: string;
          featuredImageUrl?: string;
        };
        dryRun?: boolean;
        simulateError?: SimulatedErrorMode;
      };

      const integ = body.integration;
      const blog = body.blog;
      const platformRaw = String(integ?.platform || 'wordpress').trim().toLowerCase();
      if (!isSupportedPlatform(platformRaw)) {
        res.status(400).json({ error: 'Unsupported publishing platform.' });
        return;
      }

      const encryptedCiphertext = integ?.encryptedSecret || integ?.encryptedPassword;
      if (
        !integ ||
        !integ.siteUrl ||
        !integ.siteHost ||
        !encryptedCiphertext ||
        !integ.iv ||
        !integ.authTag ||
        !integ.keyVersion
      ) {
        res.status(400).json({ error: 'Missing encrypted publishing integration credentials.' });
        return;
      }

      if (!blog || !blog.blogBodyHtml) {
        res.status(400).json({ error: 'Generated blog content is required before publishing.' });
        return;
      }

      const adapter = getPublisherAdapter(platformRaw);
      const isDryRun = typeof body.dryRun === 'boolean' ? body.dryRun : Boolean(integ.dryRun);
      const secret = decryptIntegrationSecret({
        userId: uid,
        platform: platformRaw,
        siteHost: String(integ.siteHost),
        encryptedSecret: String(encryptedCiphertext),
        iv: String(integ.iv),
        authTag: String(integ.authTag),
        keyVersion: String(integ.keyVersion),
      });

      const normalized = await adapter.normalizeConnection({
        platform: platformRaw,
        siteUrl: integ.siteUrl,
        accountLabel: integ.accountLabel || integ.wpUsername,
        secret,
        config: integ.config,
        dryRun: isDryRun,
      });

      if (normalized.siteHost.toLowerCase() !== String(integ.siteHost).toLowerCase()) {
        res.status(400).json({ error: 'Integration host mismatch detected.' });
        return;
      }

      const payload = normalizeBlogToPublishPayload(blog, {
        status: body.payloadOverrides?.status || integ.defaultStatus || 'draft',
        slug: body.payloadOverrides?.slug,
        featuredImageUrl: body.payloadOverrides?.featuredImageUrl,
      });

      const ctx = {
        platform: platformRaw,
        siteUrl: normalized.siteUrl,
        siteHost: normalized.siteHost,
        accountLabel: normalized.accountLabel,
        secret,
        config: normalized.config || integ.config,
        integration: integ,
      };

      const simulateError: SimulatedErrorMode =
        body.simulateError === '401' || body.simulateError === '422' || body.simulateError === '429'
          ? body.simulateError
          : 'none';

      const result = isDryRun
        ? await executeDryRunPublish(ctx, payload, simulateError)
        : await executeLivePublish(ctx, payload, blog);

      const legacyWpSync =
        platformRaw === 'wordpress' && !isDryRun
          ? {
              postId: Number(result.sync.postId) || 0,
              editUrl: result.sync.editUrl || result.sync.externalUrl,
              previewUrl: result.sync.externalUrl,
              siteUrl: result.sync.siteUrl,
              status: 'draft' as const,
              tagCount: result.sync.tagCount,
              metaApplied: Boolean(result.sync.metaApplied),
              warning: result.sync.warning,
              syncedAtMs: result.sync.syncedAtMs,
            }
          : undefined;

      res.json({
        publishSync: result.sync,
        wordpressSync: legacyWpSync,
        inspection: result.inspection,
      });
    } catch (err) {
      if (err instanceof PublishingError) {
        res.status(err.status).json({
          error: err.message,
          inspection: err.inspection,
          responseBody: err.responseBody,
        });
        return;
      }
      if (err instanceof WordPressError || err instanceof UnsafeUrlError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to publish blog article.',
      });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'Each uploaded file must be 10 MB or smaller to stay within free-tier memory limits.',
        });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        res.status(400).json({
          error: `You can upload up to ${MAX_FILES_PER_RUN} files per session.`,
        });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexFile = path.join(distDir, 'index.html');
    const indexExists = fs.existsSync(indexFile);
    app.use(express.static(distDir));
    app.get('*', spaLimiter, (_req: Request, res: Response) => {
      if (indexExists) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioDesk server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
