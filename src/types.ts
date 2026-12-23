export type TaskId =
  | 'extract'
  | 'report'
  | 'merge_data_pdf'
  | 'merge_pdfs'
  | 'blog';

export type BlogCategoryId = 'food' | 'islamic' | 'lifestyle' | 'tech_seo';

export type ReportStyle = 'executive' | 'analytical' | 'comparison';

export interface BlogRuleSet {
  id: BlogCategoryId;
  label: string;
  description: string;
  filename: string;
  content: string;
}

export interface UploadedFileMeta {
  id: string;
  file: File;
  name: string;
  size: number;
  mimeType: string;
  ext: string;
  pageCount?: number;
  previewText?: string;
  pageRange?: string;
}

export interface ExtractedItem {
  id: string;
  sourceFile: string;
  category: string;
  label: string;
  value: string;
  context: string;
}

export interface DetectedQuote {
  speaker: string;
  role?: string;
  quote: string;
}

export interface DocumentSummary {
  fileName: string;
  fileType: string;
  summary: string;
  keyPoints: string[];
  detectedQuotes: DetectedQuote[];
}

export interface MergedRecord {
  field: string;
  consolidatedValue: string;
  sources: string[];
}

export interface ExtractionResult {
  items: ExtractedItem[];
  documents: DocumentSummary[];
  mergedRecords: MergedRecord[];
}

export interface ReportSection {
  heading: string;
  content: string;
  bullets: string[];
}

export interface GeneratedReport {
  title: string;
  executiveSummary: string;
  reportStyle: ReportStyle;
  sections: ReportSection[];
  keyTakeaways: string[];
}

export interface SahafiunReference {
  title: string;
  url: string;
  snippet?: string;
  category?: string;
  source?: 'local-index' | 'live-site';
  siteHost?: string;
  linkedInArticle: boolean;
}

export type PublishingPlatform =
  | 'wordpress'
  | 'ghost'
  | 'webflow'
  | 'shopify'
  | 'beehiiv'
  | 'hashnode'
  | 'blogger';

export type PublishPostStatus = 'draft' | 'published';

export type SimulatedErrorMode = 'none' | '401' | '422' | '429';

export interface PublishingFieldSlugs {
  nameField?: string;
  slugField?: string;
  bodyField?: string;
  excerptField?: string;
  imageField?: string;
}

export interface PublishingPlatformConfig extends PublishingFieldSlugs {
  collectionId?: string;
  blogId?: string;
  publicationId?: string;
}

export interface PublishPayload {
  title: string;
  htmlContent: string;
  markdownContent: string;
  excerpt: string;
  slug: string;
  tags: string[];
  featuredImageUrl?: string;
  status: PublishPostStatus;
}

export interface ApiRequestInspection {
  platform: PublishingPlatform;
  dryRun: boolean;
  simulatedError?: SimulatedErrorMode;
  method: string;
  endpoint: string;
  headers: Record<string, string>;
  payload: unknown;
  responseStatus: number;
  responseBody: unknown;
  durationMs: number;
  timestampMs: number;
}

export interface PublishSyncMeta {
  platform: PublishingPlatform;
  postId: string;
  externalUrl: string;
  editUrl?: string;
  siteUrl: string;
  status: PublishPostStatus;
  dryRun: boolean;
  tagCount?: number;
  metaApplied?: boolean;
  warning?: string;
  syncedAtMs: number;
}

export interface PublishingIntegrationRecord {
  userId: string;
  platform: PublishingPlatform;
  siteUrl: string;
  siteHost: string;
  accountLabel: string;
  wpUsername?: string;
  encryptedSecret: string;
  encryptedPassword?: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  autoPushDraft: boolean;
  defaultStatus: PublishPostStatus;
  dryRun: boolean;
  config?: PublishingPlatformConfig;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface WordPressSyncMeta {
  postId: number;
  editUrl: string;
  previewUrl?: string;
  siteUrl: string;
  status: 'draft';
  tagCount?: number;
  metaApplied: boolean;
  warning?: string;
  syncedAtMs: number;
}

export interface WordPressIntegrationRecord {
  userId: string;
  siteUrl: string;
  siteHost: string;
  wpUsername: string;
  encryptedPassword: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  autoPushDraft: boolean;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface GeneratedBlog {
  category: BlogCategoryId;
  categoryLabel: string;
  ruleFile: string;
  blogTitle?: string;
  wordpressExcerpt: string;
  blogBodyHtml: string;
  socialMediaPost: string;
  hashtags?: string[];
  verification?: string;
  sahafiunSearchPerformed?: boolean;
  localIndexCount?: number;
  usedLiveSiteFallback?: boolean;
  crossLinkSourceLabel?: string;
  checkedLiveSites?: string[];
  relatedArticles?: SahafiunReference[];
  wordpressSync?: WordPressSyncMeta;
  publishSync?: PublishSyncMeta;
}

export interface TaskChecklistState {
  extract: boolean;
  report: boolean;
  merge_data_pdf: boolean;
  merge_pdfs: boolean;
  blog: boolean;
}

export type OutputTaskType = TaskId | 'multi_task';

export interface PdfSummaryMeta {
  mergedDataExported: boolean;
  combinedPdfExported: boolean;
  totalPages?: number;
  fileBreakdown?: Array<{ name: string; pages: number }>;
}

export interface UserOutputRecord {
  id: string;
  userId: string;
  title: string;
  taskType: OutputTaskType;
  summary: string;
  sourceFiles: string[];
  tasksRun: TaskId[];
  ruleCategory: string;
  ruleFile: string;
  extractionData?: ExtractionResult;
  reportData?: GeneratedReport;
  blogData?: GeneratedBlog;
  pdfSummary?: PdfSummaryMeta;
  wordpressSync?: WordPressSyncMeta;
  publishSync?: PublishSyncMeta;
  createdAtMs: number;
  updatedAtMs: number;
}
