import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db } from '../firebase.ts';
import type {
  ExtractionResult,
  GeneratedBlog,
  GeneratedReport,
  OutputTaskType,
  PdfSummaryMeta,
  PublishingIntegrationRecord,
  PublishingPlatform,
  PublishingPlatformConfig,
  PublishPostStatus,
  PublishSyncMeta,
  TaskId,
  UserOutputRecord,
  WordPressIntegrationRecord,
  WordPressSyncMeta,
} from '../types.ts';

export const PUBLISHING_PLATFORMS: PublishingPlatform[] = [
  'wordpress',
  'ghost',
  'webflow',
  'shopify',
  'beehiiv',
  'hashnode',
  'blogger',
];

export const OUTPUTS_PAGE_SIZE = 20;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function truncateText(input: string, maxLen: number): string {
  const trimmed = (input || '').trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxLen - 3))}...`;
}

function compactExtraction(ext: ExtractionResult): ExtractionResult {
  return stripUndefinedDeep({
    items: (ext.items || []).slice(0, 80).map((it) => ({
      id: truncateText(it.id, 64),
      sourceFile: truncateText(it.sourceFile, 200),
      category: truncateText(it.category, 64),
      label: truncateText(it.label, 140),
      value: truncateText(it.value, 600),
      context: truncateText(it.context, 400),
    })),
    documents: (ext.documents || []).slice(0, 15).map((d) => ({
      fileName: truncateText(d.fileName, 200),
      fileType: truncateText(d.fileType, 40),
      summary: truncateText(d.summary, 1000),
      keyPoints: (d.keyPoints || []).slice(0, 10).map((k) => truncateText(k, 320)),
      detectedQuotes: (d.detectedQuotes || []).slice(0, 8).map((q) => ({
        speaker: truncateText(q.speaker, 120),
        role: q.role ? truncateText(q.role, 120) : undefined,
        quote: truncateText(q.quote, 500),
      })),
    })),
    mergedRecords: (ext.mergedRecords || []).slice(0, 60).map((m) => ({
      field: truncateText(m.field, 140),
      consolidatedValue: truncateText(m.consolidatedValue, 600),
      sources: (m.sources || []).slice(0, 15).map((s) => truncateText(s, 200)),
    })),
  });
}

function compactReport(rep: GeneratedReport): GeneratedReport {
  return stripUndefinedDeep({
    title: truncateText(rep.title, 240),
    executiveSummary: truncateText(rep.executiveSummary, 2500),
    reportStyle: rep.reportStyle,
    sections: (rep.sections || []).slice(0, 20).map((s) => ({
      heading: truncateText(s.heading, 200),
      content: truncateText(s.content, 4000),
      bullets: (s.bullets || []).slice(0, 15).map((b) => truncateText(b, 400)),
    })),
    keyTakeaways: (rep.keyTakeaways || []).slice(0, 20).map((t) => truncateText(t, 400)),
  });
}

function compactBlog(blog: GeneratedBlog): GeneratedBlog {
  return stripUndefinedDeep({
    category: blog.category,
    categoryLabel: truncateText(blog.categoryLabel, 100),
    ruleFile: truncateText(blog.ruleFile, 128),
    blogTitle: blog.blogTitle ? truncateText(blog.blogTitle, 240) : undefined,
    wordpressExcerpt: truncateText(blog.wordpressExcerpt, 320),
    blogBodyHtml: truncateText(blog.blogBodyHtml, 60000),
    socialMediaPost: truncateText(blog.socialMediaPost, 450),
    hashtags: blog.hashtags ? blog.hashtags.slice(0, 5).map((h) => truncateText(h, 64)) : undefined,
    verification: blog.verification ? truncateText(blog.verification, 2500) : undefined,
    sahafiunSearchPerformed: Boolean(blog.sahafiunSearchPerformed),
    localIndexCount: blog.localIndexCount,
    usedLiveSiteFallback: blog.usedLiveSiteFallback,
    crossLinkSourceLabel: blog.crossLinkSourceLabel
      ? truncateText(blog.crossLinkSourceLabel, 140)
      : undefined,
    checkedLiveSites: blog.checkedLiveSites
      ? blog.checkedLiveSites.slice(0, 5).map((h) => truncateText(h, 120))
      : undefined,
    relatedArticles: (blog.relatedArticles || []).slice(0, 15).map((r) => ({
      title: truncateText(r.title, 240),
      url: truncateText(r.url, 500),
      snippet: r.snippet ? truncateText(r.snippet, 300) : undefined,
      category: r.category ? truncateText(r.category, 80) : undefined,
      source: r.source,
      siteHost: r.siteHost ? truncateText(r.siteHost, 120) : undefined,
      linkedInArticle: Boolean(r.linkedInArticle),
    })),
    wordpressSync: blog.wordpressSync ? compactWordPressSync(blog.wordpressSync) : undefined,
    publishSync: blog.publishSync ? compactPublishSync(blog.publishSync) : undefined,
  });
}

function compactPublishSync(sync: PublishSyncMeta): PublishSyncMeta {
  return stripUndefinedDeep({
    platform: sync.platform,
    postId: truncateText(String(sync.postId || ''), 160),
    externalUrl: truncateText(sync.externalUrl || '', 500),
    editUrl: sync.editUrl ? truncateText(sync.editUrl, 500) : undefined,
    siteUrl: truncateText(sync.siteUrl || '', 256),
    status: sync.status === 'published' ? 'published' : 'draft',
    dryRun: Boolean(sync.dryRun),
    tagCount: typeof sync.tagCount === 'number' ? sync.tagCount : undefined,
    metaApplied: typeof sync.metaApplied === 'boolean' ? sync.metaApplied : undefined,
    warning: sync.warning ? truncateText(sync.warning, 500) : undefined,
    syncedAtMs: Number(sync.syncedAtMs) || Date.now(),
  });
}

function compactWordPressSync(sync: WordPressSyncMeta): WordPressSyncMeta {
  return stripUndefinedDeep({
    postId: Number(sync.postId) || 0,
    editUrl: truncateText(sync.editUrl, 500),
    previewUrl: sync.previewUrl ? truncateText(sync.previewUrl, 500) : undefined,
    siteUrl: truncateText(sync.siteUrl, 256),
    status: 'draft',
    tagCount: typeof sync.tagCount === 'number' ? sync.tagCount : undefined,
    metaApplied: Boolean(sync.metaApplied),
    warning: sync.warning ? truncateText(sync.warning, 500) : undefined,
    syncedAtMs: Number(sync.syncedAtMs) || Date.now(),
  });
}

function compactPdfSummary(pdf: PdfSummaryMeta): PdfSummaryMeta {
  return stripUndefinedDeep({
    mergedDataExported: Boolean(pdf.mergedDataExported),
    combinedPdfExported: Boolean(pdf.combinedPdfExported),
    totalPages: typeof pdf.totalPages === 'number' ? pdf.totalPages : undefined,
    fileBreakdown: pdf.fileBreakdown
      ? pdf.fileBreakdown.slice(0, 20).map((f) => ({
          name: truncateText(f.name, 200),
          pages: f.pages,
        }))
      : undefined,
  });
}

export const TERMS_URL = 'https://sahafiun.com/terms-conditions/#part-c-research-tool';

export async function getUserRegistrationStatus(uid: string): Promise<{
  registered: boolean;
  hasAcceptedTerms: boolean;
}> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) {
      return { registered: false, hasAcceptedTerms: false };
    }
    const data = snap.data() || {};
    return {
      registered: true,
      hasAcceptedTerms: Boolean(data.termsAcceptedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = truncateText(user.displayName || user.email || 'Google User', 120) || 'Google User';
  const email = truncateText(user.email || '', 254);
  const photoURL = user.photoURL ? truncateText(user.photoURL, 512) : undefined;

  let existingSnap: DocumentSnapshot;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    const payload: Record<string, unknown> = {
      uid: user.uid,
      displayName,
      email,
      termsAcceptedAt: serverTimestamp(),
      termsUrl: TERMS_URL,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (photoURL) payload.photoURL = photoURL;
    try {
      await setDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const prev = existingSnap.data() || {};
  const needsTermsMigration = !prev.termsAcceptedAt;
  const changed =
    needsTermsMigration ||
    prev.displayName !== displayName ||
    prev.email !== email ||
    (photoURL || undefined) !== (prev.photoURL || undefined);

  if (changed) {
    const updatePayload: Record<string, unknown> = {
      displayName,
      email,
      updatedAt: serverTimestamp(),
    };
    if (photoURL) updatePayload.photoURL = photoURL;
    if (needsTermsMigration) {
      updatePayload.termsAcceptedAt = serverTimestamp();
      updatePayload.termsUrl = TERMS_URL;
    }
    try {
      await updateDoc(ref, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export interface SaveOutputInput {
  userId: string;
  title: string;
  taskType: OutputTaskType;
  summary: string;
  sourceFiles: string[];
  tasksRun: TaskId[];
  ruleCategory?: string;
  ruleFile?: string;
  extractionData?: ExtractionResult | null;
  reportData?: GeneratedReport | null;
  blogData?: GeneratedBlog | null;
  pdfSummary?: PdfSummaryMeta | null;
  wordpressSync?: WordPressSyncMeta | null;
  publishSync?: PublishSyncMeta | null;
}

export async function saveUserOutput(input: SaveOutputInput): Promise<string> {
  const outputId = `out-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${input.userId}/outputs/${outputId}`;

  const safeFiles = (input.sourceFiles.length > 0 ? input.sourceFiles : ['untitled'])
    .slice(0, 20)
    .map((f) => truncateText(f, 260) || 'untitled');
  const safeTasks = (input.tasksRun.length > 0 ? input.tasksRun : ['extract' as TaskId]).slice(0, 5);

  const docPayload: Record<string, unknown> = {
    userId: input.userId,
    title: truncateText(input.title, 240) || 'Document Run',
    taskType: input.taskType,
    summary: truncateText(input.summary, 1000),
    sourceFiles: safeFiles,
    tasksRun: safeTasks,
    ruleCategory: truncateText(input.ruleCategory || '', 64),
    ruleFile: truncateText(input.ruleFile || '', 128),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.extractionData) {
    docPayload.extractionData = compactExtraction(input.extractionData);
  }
  if (input.reportData) {
    docPayload.reportData = compactReport(input.reportData);
  }
  if (input.blogData) {
    docPayload.blogData = compactBlog(input.blogData);
  }
  if (input.pdfSummary) {
    docPayload.pdfSummary = compactPdfSummary(input.pdfSummary);
  }
  if (input.wordpressSync) {
    docPayload.wordpressSync = compactWordPressSync(input.wordpressSync);
  }
  if (input.publishSync) {
    docPayload.publishSync = compactPublishSync(input.publishSync);
  }

  try {
    await setDoc(doc(db, 'users', input.userId, 'outputs', outputId), docPayload);
    return outputId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOutputWordPressSync(
  userId: string,
  outputId: string,
  sync: WordPressSyncMeta
): Promise<void> {
  const path = `users/${userId}/outputs/${outputId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'outputs', outputId), {
      wordpressSync: compactWordPressSync(sync),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOutputPublishSync(
  userId: string,
  outputId: string,
  sync: PublishSyncMeta,
  legacyWpSync?: WordPressSyncMeta
): Promise<void> {
  const path = `users/${userId}/outputs/${outputId}`;
  try {
    const patch: Record<string, unknown> = {
      publishSync: compactPublishSync(sync),
      updatedAt: serverTimestamp(),
    };
    if (legacyWpSync) {
      patch.wordpressSync = compactWordPressSync(legacyWpSync);
    }
    await updateDoc(doc(db, 'users', userId, 'outputs', outputId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function mapDocToOutputRecord(snap: QueryDocumentSnapshot): UserOutputRecord {
  const d = snap.data();
  const createdTs = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
  const updatedTs = d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : createdTs;

  return {
    id: snap.id,
    userId: String(d.userId || ''),
    title: String(d.title || 'Saved Output'),
    taskType: (d.taskType || 'extract') as OutputTaskType,
    summary: String(d.summary || ''),
    sourceFiles: Array.isArray(d.sourceFiles) ? d.sourceFiles.map(String) : [],
    tasksRun: Array.isArray(d.tasksRun) ? (d.tasksRun as TaskId[]) : [],
    ruleCategory: String(d.ruleCategory || ''),
    ruleFile: String(d.ruleFile || ''),
    extractionData: d.extractionData as ExtractionResult | undefined,
    reportData: d.reportData as GeneratedReport | undefined,
    blogData: d.blogData as GeneratedBlog | undefined,
    pdfSummary: d.pdfSummary as PdfSummaryMeta | undefined,
    wordpressSync: d.wordpressSync as WordPressSyncMeta | undefined,
    publishSync: d.publishSync as PublishSyncMeta | undefined,
    createdAtMs: createdTs,
    updatedAtMs: updatedTs,
  };
}

export interface OutputsPageResult {
  items: UserOutputRecord[];
  hasMore: boolean;
  lastDoc: QueryDocumentSnapshot | null;
}

export async function fetchUserOutputsPage(
  userId: string,
  cursor?: QueryDocumentSnapshot | null
): Promise<OutputsPageResult> {
  const path = `users/${userId}/outputs`;
  const colRef = collection(db, 'users', userId, 'outputs');

  try {
    const q = cursor
      ? query(
          colRef,
          where('userId', '==', userId),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(cursor),
          limit(OUTPUTS_PAGE_SIZE + 1)
        )
      : query(
          colRef,
          where('userId', '==', userId),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(OUTPUTS_PAGE_SIZE + 1)
        );

    const snapshot = await getDocs(q);
    const hasMore = snapshot.docs.length > OUTPUTS_PAGE_SIZE;
    const pageDocs = hasMore ? snapshot.docs.slice(0, OUTPUTS_PAGE_SIZE) : snapshot.docs;
    return {
      items: pageDocs.map(mapDocToOutputRecord),
      hasMore,
      lastDoc: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    // Graceful fallback if composite index is still provisioning on Enterprise/Standard Firestore
    if (msg.includes('failed-precondition') || msg.includes('requires an index')) {
      try {
        const fallbackQ = query(colRef, where('userId', '==', userId), limit(50));
        const snapshot = await getDocs(fallbackQ);
        const mapped = snapshot.docs.map(mapDocToOutputRecord).sort((a, b) => b.createdAtMs - a.createdAtMs);
        return {
          items: mapped.slice(0, OUTPUTS_PAGE_SIZE),
          hasMore: false,
          lastDoc: null,
        };
      } catch (innerError) {
        handleFirestoreError(innerError, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteUserOutput(userId: string, outputId: string): Promise<void> {
  const path = `users/${userId}/outputs/${outputId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'outputs', outputId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getWordPressIntegration(
  userId: string
): Promise<WordPressIntegrationRecord | null> {
  const path = `users/${userId}/integrations/wordpress`;
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'integrations', 'wordpress'));
    if (!snap.exists()) return null;
    const d = snap.data() || {};
    return {
      userId: String(d.userId || userId),
      siteUrl: String(d.siteUrl || ''),
      siteHost: String(d.siteHost || ''),
      wpUsername: String(d.wpUsername || ''),
      encryptedPassword: String(d.encryptedPassword || ''),
      iv: String(d.iv || ''),
      authTag: String(d.authTag || ''),
      keyVersion: String(d.keyVersion || ''),
      autoPushDraft: Boolean(d.autoPushDraft),
      createdAtMs: d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : undefined,
      updatedAtMs: d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveWordPressIntegration(params: {
  userId: string;
  siteUrl: string;
  siteHost: string;
  wpUsername: string;
  encryptedPassword: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  autoPushDraft: boolean;
}): Promise<WordPressIntegrationRecord> {
  const path = `users/${params.userId}/integrations/wordpress`;
  const ref = doc(db, 'users', params.userId, 'integrations', 'wordpress');

  let existingSnap: DocumentSnapshot;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const baseFields = {
    siteUrl: truncateText(params.siteUrl, 256),
    siteHost: truncateText(params.siteHost, 253),
    wpUsername: truncateText(params.wpUsername, 120),
    encryptedPassword: truncateText(params.encryptedPassword, 2048),
    iv: truncateText(params.iv, 64),
    authTag: truncateText(params.authTag, 64),
    keyVersion: truncateText(params.keyVersion, 32),
    autoPushDraft: Boolean(params.autoPushDraft),
    updatedAt: serverTimestamp(),
  };

  if (!existingSnap.exists()) {
    try {
      await setDoc(ref, {
        userId: params.userId,
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, baseFields);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  return {
    userId: params.userId,
    siteUrl: baseFields.siteUrl,
    siteHost: baseFields.siteHost,
    wpUsername: baseFields.wpUsername,
    encryptedPassword: baseFields.encryptedPassword,
    iv: baseFields.iv,
    authTag: baseFields.authTag,
    keyVersion: baseFields.keyVersion,
    autoPushDraft: baseFields.autoPushDraft,
    updatedAtMs: Date.now(),
  };
}

export async function updateWordPressAutoPush(
  userId: string,
  autoPushDraft: boolean
): Promise<void> {
  const path = `users/${userId}/integrations/wordpress`;
  try {
    await updateDoc(doc(db, 'users', userId, 'integrations', 'wordpress'), {
      autoPushDraft: Boolean(autoPushDraft),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWordPressIntegration(userId: string): Promise<void> {
  const path = `users/${userId}/integrations/wordpress`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'integrations', 'wordpress'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function compactPublishingConfig(
  cfg?: PublishingPlatformConfig
): PublishingPlatformConfig | undefined {
  if (!cfg) return undefined;
  const out: PublishingPlatformConfig = {};
  if (cfg.collectionId) out.collectionId = truncateText(cfg.collectionId, 160);
  if (cfg.blogId) out.blogId = truncateText(cfg.blogId, 160);
  if (cfg.publicationId) out.publicationId = truncateText(cfg.publicationId, 160);
  if (cfg.nameField) out.nameField = truncateText(cfg.nameField, 80);
  if (cfg.slugField) out.slugField = truncateText(cfg.slugField, 80);
  if (cfg.bodyField) out.bodyField = truncateText(cfg.bodyField, 80);
  if (cfg.excerptField) out.excerptField = truncateText(cfg.excerptField, 80);
  if (cfg.imageField) out.imageField = truncateText(cfg.imageField, 80);
  return Object.keys(out).length > 0 ? out : undefined;
}

function mapDocToPublishingIntegration(
  platform: PublishingPlatform,
  userId: string,
  d: Record<string, unknown>
): PublishingIntegrationRecord {
  const encryptedSecret = String(d.encryptedSecret || d.encryptedPassword || '');
  const accountLabel = String(d.accountLabel || d.wpUsername || d.siteHost || platform);
  return {
    userId: String(d.userId || userId),
    platform: (d.platform as PublishingPlatform) || platform,
    siteUrl: String(d.siteUrl || ''),
    siteHost: String(d.siteHost || ''),
    accountLabel,
    wpUsername: d.wpUsername ? String(d.wpUsername) : undefined,
    encryptedSecret,
    encryptedPassword: d.encryptedPassword ? String(d.encryptedPassword) : undefined,
    iv: String(d.iv || ''),
    authTag: String(d.authTag || ''),
    keyVersion: String(d.keyVersion || ''),
    autoPushDraft: Boolean(d.autoPushDraft),
    defaultStatus: d.defaultStatus === 'published' ? 'published' : 'draft',
    dryRun: Boolean(d.dryRun),
    config: d.config ? (d.config as PublishingPlatformConfig) : undefined,
    createdAtMs: d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : undefined,
    updatedAtMs: d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : undefined,
  };
}

export async function getAllPublishingIntegrations(
  userId: string
): Promise<Partial<Record<PublishingPlatform, PublishingIntegrationRecord>>> {
  const result: Partial<Record<PublishingPlatform, PublishingIntegrationRecord>> = {};
  const snaps = await Promise.all(
    PUBLISHING_PLATFORMS.map(async (platform) => {
      const path = `users/${userId}/integrations/${platform}`;
      try {
        const snap = await getDoc(doc(db, 'users', userId, 'integrations', platform));
        return { platform, snap };
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      }
    })
  );

  for (const { platform, snap } of snaps) {
    if (snap.exists()) {
      result[platform] = mapDocToPublishingIntegration(
        platform,
        userId,
        (snap.data() || {}) as Record<string, unknown>
      );
    }
  }
  return result;
}

export async function savePublishingIntegration(params: {
  userId: string;
  platform: PublishingPlatform;
  siteUrl: string;
  siteHost: string;
  accountLabel: string;
  encryptedSecret: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  autoPushDraft: boolean;
  defaultStatus: PublishPostStatus;
  dryRun: boolean;
  config?: PublishingPlatformConfig;
}): Promise<PublishingIntegrationRecord> {
  const path = `users/${params.userId}/integrations/${params.platform}`;
  const ref = doc(db, 'users', params.userId, 'integrations', params.platform);

  let existingSnap: DocumentSnapshot;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const safeConfig = compactPublishingConfig(params.config);
  const safeSecret = truncateText(params.encryptedSecret, 2048);
  const safeLabel = truncateText(params.accountLabel, 160) || params.platform;

  const baseFields: Record<string, unknown> = {
    platform: params.platform,
    siteUrl: truncateText(params.siteUrl, 256),
    siteHost: truncateText(params.siteHost, 253),
    accountLabel: safeLabel,
    encryptedSecret: safeSecret,
    iv: truncateText(params.iv, 64),
    authTag: truncateText(params.authTag, 64),
    keyVersion: truncateText(params.keyVersion, 32),
    autoPushDraft: Boolean(params.autoPushDraft),
    defaultStatus: params.defaultStatus === 'published' ? 'published' : 'draft',
    dryRun: Boolean(params.dryRun),
    updatedAt: serverTimestamp(),
  };

  if (params.platform === 'wordpress') {
    baseFields.wpUsername = truncateText(safeLabel, 120);
    baseFields.encryptedPassword = safeSecret;
  }
  if (safeConfig) {
    baseFields.config = safeConfig;
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(ref, {
        userId: params.userId,
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, baseFields);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  return {
    userId: params.userId,
    platform: params.platform,
    siteUrl: String(baseFields.siteUrl),
    siteHost: String(baseFields.siteHost),
    accountLabel: safeLabel,
    wpUsername: params.platform === 'wordpress' ? truncateText(safeLabel, 120) : undefined,
    encryptedSecret: safeSecret,
    encryptedPassword: params.platform === 'wordpress' ? safeSecret : undefined,
    iv: String(baseFields.iv),
    authTag: String(baseFields.authTag),
    keyVersion: String(baseFields.keyVersion),
    autoPushDraft: Boolean(params.autoPushDraft),
    defaultStatus: params.defaultStatus === 'published' ? 'published' : 'draft',
    dryRun: Boolean(params.dryRun),
    config: safeConfig,
    updatedAtMs: Date.now(),
  };
}

export async function updatePublishingPreferences(
  userId: string,
  platform: PublishingPlatform,
  prefs: {
    autoPushDraft?: boolean;
    defaultStatus?: PublishPostStatus;
    dryRun?: boolean;
  }
): Promise<void> {
  const path = `users/${userId}/integrations/${platform}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof prefs.autoPushDraft === 'boolean') {
    patch.autoPushDraft = prefs.autoPushDraft;
  }
  if (prefs.defaultStatus === 'draft' || prefs.defaultStatus === 'published') {
    patch.defaultStatus = prefs.defaultStatus;
  }
  if (typeof prefs.dryRun === 'boolean') {
    patch.dryRun = prefs.dryRun;
  }
  try {
    await updateDoc(doc(db, 'users', userId, 'integrations', platform), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePublishingIntegration(
  userId: string,
  platform: PublishingPlatform
): Promise<void> {
  const path = `users/${userId}/integrations/${platform}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'integrations', platform));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
