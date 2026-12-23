import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  FileText,
  FolderOpen,
  Globe,
  HelpCircle,
  History,
  Loader2,
  LogOut,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ApiRequestInspection,
  BlogCategoryId,
  BlogRuleSet,
  ExtractionResult,
  GeneratedBlog,
  GeneratedReport,
  OutputTaskType,
  PdfSummaryMeta,
  PublishingIntegrationRecord,
  PublishingPlatform,
  PublishPostStatus,
  PublishSyncMeta,
  ReportStyle,
  SimulatedErrorMode,
  TaskChecklistState,
  TaskId,
  UploadedFileMeta,
  UserOutputRecord,
  WordPressSyncMeta,
} from './types.ts';
import { auth, getAuthHeaders, signInWithGoogle, signOutUser } from './firebase.ts';
import {
  deleteUserOutput,
  ensureUserProfile,
  fetchUserOutputsPage,
  getAllPublishingIntegrations,
  getUserRegistrationStatus,
  saveUserOutput,
  TERMS_URL,
  updateOutputPublishSync,
  updatePublishingPreferences,
} from './services/firestoreOutputs.ts';
import { ExtractedDataView } from './components/ExtractedDataView.tsx';
import { ReportView } from './components/ReportView.tsx';
import { PdfStudioView } from './components/PdfStudioView.tsx';
import { BlogStudioView } from './components/BlogStudioView.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import { SignInScreen } from './components/SignInScreen.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { TermsModal } from './components/TermsModal.tsx';
import { PublishingSettingsModal } from './components/PublishingSettingsModal.tsx';
import { HelpView } from './components/HelpView.tsx';
import { createSampleFilesForCategory } from './components/SampleLoader.ts';
import { PLATFORM_INFO } from './utils/publishingPlatforms.ts';
import { safeReadJsonResponse } from './utils/safeFetchJson.ts';

const TERMS_ACCEPTED_STORAGE_KEY = 'foliodesk_terms_accepted_v1';
const ACTIVE_PLATFORM_STORAGE_KEY = 'foliodesk_active_publisher_v1';
const DRY_RUN_STORAGE_KEY = 'foliodesk_dry_run_v1';

function serializeExtractionContext(extraction: ExtractionResult | null | undefined): string {
  if (!extraction) return '';
  const parts: string[] = [];

  for (const doc of extraction.documents || []) {
    parts.push(`Document: ${doc.fileName} (${doc.fileType})`);
    if (doc.summary) parts.push(`Summary: ${doc.summary}`);
    if (Array.isArray(doc.keyPoints) && doc.keyPoints.length > 0) {
      parts.push(`Key Points:\n- ${doc.keyPoints.slice(0, 12).join('\n- ')}`);
    }
    if (Array.isArray(doc.detectedQuotes) && doc.detectedQuotes.length > 0) {
      parts.push(
        `Quotes:\n${doc.detectedQuotes
          .slice(0, 8)
          .map((q) => `- "${q.quote}" (${q.speaker}${q.role ? `, ${q.role}` : ''})`)
          .join('\n')}`
      );
    }
  }

  if (Array.isArray(extraction.mergedRecords) && extraction.mergedRecords.length > 0) {
    parts.push(
      `Merged Facts:\n${extraction.mergedRecords
        .slice(0, 15)
        .map((r) => `- ${r.field}: ${r.consolidatedValue}`)
        .join('\n')}`
    );
  }

  if (Array.isArray(extraction.items) && extraction.items.length > 0) {
    parts.push(
      `Extracted Items:\n${extraction.items
        .slice(0, 20)
        .map((i) => `- [${i.category}] ${i.label}: ${i.value}`)
        .join('\n')}`
    );
  }

  return parts.join('\n\n').slice(0, 9000);
}

type ActiveTab = 'overview' | 'extract' | 'report' | 'pdf' | 'blog' | 'history' | 'help';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file
const MAX_SESSION_FILES = 15;
const MAX_SESSION_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB per session

const TASK_LABELS: Record<TaskId, string> = {
  extract: 'Extract relevant data',
  report: 'Generate report from extracted information',
  merge_data_pdf: 'Merge data and export to PDF format',
  merge_pdfs: 'Merge PDFs and combine documents into one file',
  blog: 'Create a blog article from source material',
};

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const crossLinkFileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [lastWorkspaceTab, setLastWorkspaceTab] = useState<Exclude<ActiveTab, 'help'>>('overview');
  const [files, setFiles] = useState<UploadedFileMeta[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Task Checklist ("Things to do")
  const [tasks, setTasks] = useState<TaskChecklistState>({
    extract: true,
    report: true,
    merge_data_pdf: true,
    merge_pdfs: false,
    blog: true,
  });

  // Task options
  const [extractionFocus, setExtractionFocus] = useState('');
  const [reportStyle, setReportStyle] = useState<ReportStyle>('executive');
  const [includeCover, setIncludeCover] = useState(true);
  const [includeDividers, setIncludeDividers] = useState(false);

  // Blog rules & options
  const [blogRules, setBlogRules] = useState<BlogRuleSet[]>([]);
  const [blogCategory, setBlogCategory] = useState<BlogCategoryId>('food');
  const [blogHeadline, setBlogHeadline] = useState('');
  const [blogNotes, setBlogNotes] = useState('');
  const [searchSahafiun, setSearchSahafiun] = useState(true);
  const [useBuiltInIndex, setUseBuiltInIndex] = useState(true);
  const [crossLinkFile, setCrossLinkFile] = useState<File | null>(null);
  const [checkLiveSite, setCheckLiveSite] = useState(false);
  const [checkCustomLiveSite, setCheckCustomLiveSite] = useState(false);
  const [customLiveSiteUrl, setCustomLiveSiteUrl] = useState('');
  const [sahafiunIndexCount, setSahafiunIndexCount] = useState<number | null>(null);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);

  // Execution & Results state
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [runningTask, setRunningTask] = useState<TaskId | null>(null);
  const [completedTasks, setCompletedTasks] = useState<Partial<Record<TaskId, boolean>>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [extractionResult, setExtractionResult] = useState<ExtractionResult | null>(null);
  const [report, setReport] = useState<GeneratedReport | null>(null);
  const [blog, setBlog] = useState<GeneratedBlog | null>(null);

  // Auth & Terms acceptance state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [pendingTermsUser, setPendingTermsUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [termsAcceptModalOpen, setTermsAcceptModalOpen] = useState(false);
  const [termsViewModalOpen, setTermsViewModalOpen] = useState(false);
  const termsAcceptedSessionRef = useRef(false);
  const [hasAcceptedLocally, setHasAcceptedLocally] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TERMS_ACCEPTED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Per-user Firestore history ("My Outputs") & WordPress integration
  const [historyItems, setHistoryItems] = useState<UserOutputRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyCursors, setHistoryCursors] = useState<Array<QueryDocumentSnapshot | null>>([null]);
  const [deletingOutputId, setDeletingOutputId] = useState<string | null>(null);
  const [activeOutputId, setActiveOutputId] = useState<string | null>(null);

  const [publishingIntegrations, setPublishingIntegrations] = useState<
    Partial<Record<PublishingPlatform, PublishingIntegrationRecord>>
  >({});
  const [activePublishPlatform, setActivePublishPlatform] = useState<PublishingPlatform>(() => {
    try {
      const stored = localStorage.getItem(ACTIVE_PLATFORM_STORAGE_KEY) as PublishingPlatform | null;
      if (stored && PLATFORM_INFO[stored]) return stored;
    } catch {
      // Ignore storage failure
    }
    return 'wordpress';
  });
  const [globalDryRun, setGlobalDryRun] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DRY_RUN_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [simulateErrorMode, setSimulateErrorMode] = useState<SimulatedErrorMode>('none');
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishSync, setPublishSync] = useState<PublishSyncMeta | null>(null);
  const [wpSync, setWpSync] = useState<WordPressSyncMeta | null>(null);
  const [publishInspection, setPublishInspection] = useState<ApiRequestInspection | null>(null);
  const [isPublishingPost, setIsPublishingPost] = useState(false);

  // PDF outputs (blob URLs — transient in browser memory only)
  const [mergedDataPdfUrl, setMergedDataPdfUrl] = useState<string | null>(null);
  const [combinedPdfUrl, setCombinedPdfUrl] = useState<string | null>(null);
  const [combinedTotalPages, setCombinedTotalPages] = useState<number | null>(null);
  const [combinedBreakdown, setCombinedBreakdown] = useState<{ name: string; pages: number }[]>([]);

  const loadHistoryPage = useCallback(
    async (uid: string, pageNum: number, cursorList: Array<QueryDocumentSnapshot | null>) => {
      setHistoryLoading(true);
      try {
        const cursor = cursorList[pageNum - 1] ?? null;
        const page = await fetchUserOutputsPage(uid, cursor);
        setHistoryItems(page.items);
        setHistoryHasMore(page.hasMore);
        setHistoryPage(pageNum);
        if (page.lastDoc) {
          const nextCursors = [...cursorList];
          nextCursors[pageNum] = page.lastDoc;
          setHistoryCursors(nextCursors);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to load your saved outputs.'
        );
      } finally {
        setHistoryLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        setAuthError(null);
        try {
          const status = await getUserRegistrationStatus(nextUser.uid);
          if (status.registered && status.hasAcceptedTerms) {
            // Returning registered user — proceed straight into workspace
            try {
              localStorage.setItem(TERMS_ACCEPTED_STORAGE_KEY, 'true');
            } catch {
              // Ignore storage quota issues
            }
            setHasAcceptedLocally(true);
            await ensureUserProfile(nextUser);
            setPendingTermsUser(null);
            setUser(nextUser);
          } else if (termsAcceptedSessionRef.current) {
            // First-time user who just scrolled & accepted Terms before sign-in
            await ensureUserProfile(nextUser);
            try {
              localStorage.setItem(TERMS_ACCEPTED_STORAGE_KEY, 'true');
            } catch {
              // Ignore storage quota issues
            }
            setHasAcceptedLocally(true);
            setPendingTermsUser(null);
            setUser(nextUser);
          } else {
            // Brand-new account that bypassed local Terms modal (e.g., shared device or "Sign in directly"):
            // require Terms acceptance BEFORE completing registration in Firestore
            setUser(null);
            setPendingTermsUser(nextUser);
            setTermsAcceptModalOpen(true);
          }
        } catch (err) {
          setAuthError(
            err instanceof Error ? err.message : 'Unable to verify your user registration.'
          );
          setUser(null);
        }
        setAuthReady(true);
      } else {
        setUser(null);
        setPendingTermsUser(null);
        setFiles([]);
        setExtractionResult(null);
        setReport(null);
        setBlog(null);
        setCompletedTasks({});
        setHistoryItems([]);
        setHistoryPage(1);
        setHistoryHasMore(false);
        setHistoryCursors([null]);
        setActiveOutputId(null);
        setPublishingIntegrations({});
        setPublishSync(null);
        setWpSync(null);
        setPublishInspection(null);
        setMergedDataPdfUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setCombinedPdfUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) return;
    fetch('/api/blog-rules')
      .then((res) => safeReadJsonResponse<{ rules?: BlogRuleSet[] }>(res, 'Unable to load blog rules.'))
      .then((data) => {
        if (Array.isArray(data.rules)) {
          setBlogRules(data.rules);
        }
      })
      .catch(() => {
        // Ignore initial rules fetch failure; user sees retry on action
      });

    fetch('/api/sahafiun/status')
      .then((res) =>
        safeReadJsonResponse<{ articleCount?: number }>(res, 'Unable to load Sahafiun index status.')
      )
      .then((data) => {
        if (typeof data.articleCount === 'number') {
          setSahafiunIndexCount(data.articleCount);
        }
      })
      .catch(() => {
        // Ignore non-critical index stats error
      });

    getAllPublishingIntegrations(user.uid)
      .then((records) => {
        setPublishingIntegrations(records);
      })
      .catch(() => {
        // Handled cleanly if user opens Publishing Settings
      });
  }, [user]);

  useEffect(() => {
    if (user && activeTab === 'history') {
      void loadHistoryPage(user.uid, 1, [null]);
    }
  }, [user, activeTab, loadHistoryPage]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (mergedDataPdfUrl) URL.revokeObjectURL(mergedDataPdfUrl);
      if (combinedPdfUrl) URL.revokeObjectURL(combinedPdfUrl);
    };
  }, [mergedDataPdfUrl, combinedPdfUrl]);

  const triggerGooglePopupSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(
        msg.includes('popup-closed-by-user')
          ? 'Sign-in popup was closed before completing.'
          : msg
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignInButtonClick = () => {
    setAuthError(null);
    if (!hasAcceptedLocally) {
      setTermsAcceptModalOpen(true);
      return;
    }
    void triggerGooglePopupSignIn();
  };

  const handleAcceptTermsAndProceed = async () => {
    termsAcceptedSessionRef.current = true;
    try {
      localStorage.setItem(TERMS_ACCEPTED_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage error
    }
    setHasAcceptedLocally(true);

    if (pendingTermsUser) {
      setIsSigningIn(true);
      try {
        await ensureUserProfile(pendingTermsUser);
        setUser(pendingTermsUser);
        setPendingTermsUser(null);
        setTermsAcceptModalOpen(false);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to complete account registration.'
        );
      } finally {
        setIsSigningIn(false);
      }
      return;
    }

    setTermsAcceptModalOpen(false);
    await triggerGooglePopupSignIn();
  };

  const handleDeclineTerms = async () => {
    setTermsAcceptModalOpen(false);
    termsAcceptedSessionRef.current = false;
    if (pendingTermsUser) {
      setPendingTermsUser(null);
      await signOutUser();
    }
  };

  const handleSignOut = async () => {
    setErrorBanner(null);
    await signOutUser();
    setActiveTab('overview');
  };

  const handleAddFiles = async (incomingList: FileList | File[]) => {
    if (!user) {
      setErrorBanner('Please sign in with Google before uploading files.');
      return;
    }

    const incoming = Array.from(incomingList);
    if (incoming.length === 0) return;

    if (files.length + incoming.length > MAX_SESSION_FILES) {
      setErrorBanner(
        `You can queue up to ${MAX_SESSION_FILES} files per session on the free tier.`
      );
      return;
    }

    for (const file of incoming) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setErrorBanner(
          `"${file.name}" exceeds the 10 MB per-file free-tier limit.`
        );
        return;
      }
    }

    const existingBytes = files.reduce((sum, f) => sum + f.size, 0);
    const incomingBytes = incoming.reduce((sum, f) => sum + f.size, 0);
    if (existingBytes + incomingBytes > MAX_SESSION_TOTAL_BYTES) {
      setErrorBanner('Total queued upload size cannot exceed 25 MB per session.');
      return;
    }

    setErrorBanner(null);
    const formData = new FormData();
    incoming.forEach((f) => formData.append('files', f));

    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/files/inspect', {
        method: 'POST',
        headers: authHeaders,
        body: formData,
      });
      const data = await safeReadJsonResponse<{
        files: Array<{
          name: string;
          mimeType: string;
          ext: string;
          size: number;
          pageCount?: number;
          previewText?: string;
        }>;
      }>(res, 'Failed to inspect uploaded files.');

      const inspectedList = data.files || [];

      const added: UploadedFileMeta[] = incoming.map((file, idx) => {
        const meta = inspectedList[idx];
        return {
          id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          name: file.name,
          size: file.size,
          mimeType: meta?.mimeType || file.type,
          ext: meta?.ext || file.name.split('.').pop()?.toLowerCase() || 'file',
          pageCount: meta?.pageCount,
          previewText: meta?.previewText,
          pageRange: '',
        };
      });

      setFiles((prev) => [...prev, ...added]);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to read uploaded files.');
    }
  };

  const handleLoadSample = async () => {
    const sampleFiles = createSampleFilesForCategory(blogCategory);
    await handleAddFiles(sampleFiles);
  };

  const handleRemoveFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleMoveFile = (index: number, direction: -1 | 1) => {
    setFiles((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleUpdatePageRange = (id: string, range: string) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, pageRange: range } : f)));
  };

  const toggleTask = (id: TaskId) => {
    setTasks((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const runDataExtraction = async (currentFiles: UploadedFileMeta[]): Promise<ExtractionResult> => {
    setRunningTask('extract');
    const authHeaders = await getAuthHeaders();
    const formData = new FormData();
    currentFiles.forEach((f) => formData.append('files', f.file));
    formData.append('extractionFocus', extractionFocus);

    const res = await fetch('/api/tasks/extract', {
      method: 'POST',
      headers: authHeaders,
      body: formData,
    });
    const data = await safeReadJsonResponse<{ extractionResult: ExtractionResult }>(
      res,
      'Data extraction failed.'
    );
    setExtractionResult(data.extractionResult);
    setCompletedTasks((prev) => ({ ...prev, extract: true }));
    return data.extractionResult;
  };

  const runReportGeneration = async (sourceExtraction: ExtractionResult): Promise<GeneratedReport> => {
    setRunningTask('report');
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/tasks/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        extractionResult: sourceExtraction,
        reportStyle,
        customInstructions: extractionFocus,
      }),
    });
    const data = await safeReadJsonResponse<{ report: GeneratedReport }>(
      res,
      'Report generation failed.'
    );
    setReport(data.report);
    setCompletedTasks((prev) => ({ ...prev, report: true }));
    return data.report;
  };

  const runMergedDataPdfExport = async (
    extData: ExtractionResult | null,
    repData: GeneratedReport | null
  ) => {
    setRunningTask('merge_data_pdf');
    const authHeaders = await getAuthHeaders();
    const res = await fetch('/api/pdf/export-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        title: repData?.title || 'Merged Document Data & Analysis',
        sourceFiles: files.map((f) => f.name),
        extractionResult: extData,
        report: repData,
      }),
    });
    if (!res.ok) {
      await safeReadJsonResponse(res, 'Failed to export merged data PDF.');
    }
    const blob = await res.blob();
    if (mergedDataPdfUrl) URL.revokeObjectURL(mergedDataPdfUrl);
    const url = URL.createObjectURL(blob);
    setMergedDataPdfUrl(url);
    setCompletedTasks((prev) => ({ ...prev, merge_data_pdf: true }));
  };

  const runMergePdfs = async (): Promise<{
    totalPages?: number;
    fileBreakdown: { name: string; pages: number }[];
  }> => {
    setRunningTask('merge_pdfs');
    const authHeaders = await getAuthHeaders();
    const formData = new FormData();
    files.forEach((f) => formData.append('files', f.file));
    formData.append('includeCover', String(includeCover));
    formData.append('includeDividers', String(includeDividers));
    formData.append('pageRanges', JSON.stringify(files.map((f) => f.pageRange || '')));

    const res = await fetch('/api/pdf/merge', {
      method: 'POST',
      headers: authHeaders,
      body: formData,
    });
    if (!res.ok) {
      await safeReadJsonResponse(res, 'Failed to merge PDFs and documents.');
    }
    const totalPagesHeader = res.headers.get('X-Total-Pages');
    const breakdownHeader = res.headers.get('X-File-Breakdown');
    const blob = await res.blob();
    if (combinedPdfUrl) URL.revokeObjectURL(combinedPdfUrl);
    const url = URL.createObjectURL(blob);
    setCombinedPdfUrl(url);
    const parsedTotal = totalPagesHeader ? parseInt(totalPagesHeader, 10) : undefined;
    setCombinedTotalPages(parsedTotal ?? null);
    let parsedBreakdown: { name: string; pages: number }[] = [];
    if (breakdownHeader) {
      try {
        parsedBreakdown = JSON.parse(breakdownHeader) as { name: string; pages: number }[];
      } catch {
        parsedBreakdown = [];
      }
    }
    setCombinedBreakdown(parsedBreakdown);
    setCompletedTasks((prev) => ({ ...prev, merge_pdfs: true }));
    return { totalPages: parsedTotal, fileBreakdown: parsedBreakdown };
  };

  const handleSelectPublishPlatform = (platform: PublishingPlatform) => {
    setActivePublishPlatform(platform);
    try {
      localStorage.setItem(ACTIVE_PLATFORM_STORAGE_KEY, platform);
    } catch {
      // Ignore storage error
    }
  };

  const handleToggleGlobalDryRun = async (enabled: boolean) => {
    setGlobalDryRun(enabled);
    try {
      localStorage.setItem(DRY_RUN_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage error
    }
    const activeInteg = publishingIntegrations[activePublishPlatform];
    if (user && activeInteg) {
      try {
        await updatePublishingPreferences(user.uid, activePublishPlatform, { dryRun: enabled });
        setPublishingIntegrations((prev) => ({
          ...prev,
          [activePublishPlatform]: { ...activeInteg, dryRun: enabled, updatedAtMs: Date.now() },
        }));
      } catch {
        // Non-fatal preference update
      }
    }
  };

  const publishBlogToPlatform = async (
    integration: PublishingIntegrationRecord,
    targetBlog: GeneratedBlog,
    opts?: {
      status?: PublishPostStatus;
      slug?: string;
      featuredImageUrl?: string;
      dryRun?: boolean;
      simulateError?: SimulatedErrorMode;
    }
  ): Promise<{
    publishSync: PublishSyncMeta;
    wordpressSync?: WordPressSyncMeta;
    inspection?: ApiRequestInspection;
  }> => {
    setIsPublishingPost(true);
    try {
      const authHeaders = await getAuthHeaders();
      const effectiveStatus = opts?.status || integration.defaultStatus || 'draft';
      const effectiveDryRun =
        typeof opts?.dryRun === 'boolean' ? opts.dryRun : globalDryRun || Boolean(integration.dryRun);

      const res = await fetch('/api/publishing/publish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          integration,
          blog: targetBlog,
          payloadOverrides: {
            status: effectiveStatus,
            slug: opts?.slug,
            featuredImageUrl: opts?.featuredImageUrl,
          },
          dryRun: effectiveDryRun,
          simulateError: effectiveDryRun ? opts?.simulateError || 'none' : 'none',
        }),
      });
      const data = await safeReadJsonResponse<{
        publishSync?: PublishSyncMeta;
        wordpressSync?: WordPressSyncMeta;
        inspection?: ApiRequestInspection;
        error?: string;
      }>(res, `Failed to publish to ${PLATFORM_INFO[integration.platform].shortLabel}.`);

      if (data.inspection) {
        setPublishInspection(data.inspection);
      }
      if (!data.publishSync) {
        throw new Error(data.error || 'Publishing returned no sync result.');
      }
      return {
        publishSync: data.publishSync,
        wordpressSync: data.wordpressSync,
        inspection: data.inspection,
      };
    } catch (err) {
      const withInspection = err as Error & { inspection?: ApiRequestInspection };
      if (withInspection.inspection) {
        setPublishInspection(withInspection.inspection);
      }
      throw err;
    } finally {
      setIsPublishingPost(false);
    }
  };

  const handlePreviewPayload = async (opts: {
    status: PublishPostStatus;
    slug?: string;
    featuredImageUrl?: string;
  }) => {
    if (!blog) return;
    setErrorBanner(null);
    const activeInteg = publishingIntegrations[activePublishPlatform];
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch('/api/publishing/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          platform: activePublishPlatform,
          integration: activeInteg || undefined,
          blog,
          payloadOverrides: opts,
        }),
      });
      const data = await safeReadJsonResponse<{
        inspection?: ApiRequestInspection;
        error?: string;
      }>(res, 'Unable to preview API payload.');
      if (data.inspection) {
        setPublishInspection(data.inspection);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to preview API payload.');
    }
  };

  const runBlogGeneration = async (
    currentFiles: UploadedFileMeta[],
    sourceExtraction?: ExtractionResult | null
  ): Promise<GeneratedBlog> => {
    setRunningTask('blog');
    setPublishSync(null);
    setWpSync(null);
    setPublishInspection(null);
    const authHeaders = await getAuthHeaders();
    const formData = new FormData();
    currentFiles.forEach((f) => formData.append('files', f.file));
    formData.append('category', blogCategory);
    formData.append('headlineOrTopic', blogHeadline);
    formData.append('extraInstructions', blogNotes);
    formData.append('searchSahafiun', String(searchSahafiun));
    formData.append('useBuiltInIndex', String(useBuiltInIndex && !crossLinkFile));
    if (crossLinkFile) {
      formData.append('crossLinkFile', crossLinkFile);
    }
    formData.append('checkLiveSite', String(checkLiveSite));
    formData.append('checkCustomLiveSite', String(checkCustomLiveSite));
    if (checkCustomLiveSite && customLiveSiteUrl.trim()) {
      formData.append('customLiveSiteUrl', customLiveSiteUrl.trim());
    }
    const extractionContext = serializeExtractionContext(sourceExtraction);
    if (extractionContext) {
      formData.append('extractionContext', extractionContext);
    }

    const res = await fetch('/api/tasks/blog', {
      method: 'POST',
      headers: authHeaders,
      body: formData,
    });
    const data = await safeReadJsonResponse<{ blog: GeneratedBlog }>(res, 'Blog generation failed.');
    setBlog(data.blog);
    setCompletedTasks((prev) => ({ ...prev, blog: true }));
    return data.blog;
  };

  const handleRunSelectedTasks = async () => {
    if (!user) {
      setErrorBanner('Please sign in with Google before running tasks.');
      return;
    }

    if (files.length === 0) {
      setErrorBanner('Please upload at least one document or load a sample file before running tasks.');
      return;
    }

    const selectedTasks = (Object.keys(tasks) as TaskId[]).filter((id) => tasks[id]);
    if (selectedTasks.length === 0) {
      setErrorBanner('Please check at least one task in the "Things to Do" checklist.');
      return;
    }

    if (tasks.blog && searchSahafiun && checkCustomLiveSite && !customLiveSiteUrl.trim()) {
      setErrorBanner(
        'Please enter a live site URL for cross-linking, or uncheck "Check another live site".'
      );
      return;
    }

    setErrorBanner(null);
    setIsRunningAll(true);
    setCompletedTasks({});

    try {
      let currentExtraction = extractionResult;
      let currentReport = report;
      let currentBlog = blog;
      let mergePdfMeta: { totalPages?: number; fileBreakdown: { name: string; pages: number }[] } | null =
        null;
      let exportedDataPdf = false;

      // Run extraction if checked OR if report/merge_data_pdf needs fresh extracted data
      if (tasks.extract || ((tasks.report || tasks.merge_data_pdf) && !currentExtraction)) {
        currentExtraction = await runDataExtraction(files);
      }

      if (tasks.report && currentExtraction) {
        currentReport = await runReportGeneration(currentExtraction);
      }

      if (tasks.merge_data_pdf && (currentExtraction || currentReport)) {
        await runMergedDataPdfExport(currentExtraction, currentReport);
        exportedDataPdf = true;
      }

      if (tasks.merge_pdfs) {
        mergePdfMeta = await runMergePdfs();
      }

      let latestPublishSync: PublishSyncMeta | undefined;
      let latestWpSync: WordPressSyncMeta | undefined;
      const activeIntegration = publishingIntegrations[activePublishPlatform];
      if (tasks.blog) {
        currentBlog = await runBlogGeneration(files, currentExtraction);
        if (currentBlog && activeIntegration && activeIntegration.autoPushDraft) {
          try {
            const published = await publishBlogToPlatform(activeIntegration, currentBlog, {
              status: activeIntegration.defaultStatus || 'draft',
              dryRun: globalDryRun || Boolean(activeIntegration.dryRun),
              simulateError: 'none',
            });
            latestPublishSync = published.publishSync;
            latestWpSync = published.wordpressSync;
            currentBlog = {
              ...currentBlog,
              publishSync: latestPublishSync,
              wordpressSync: latestWpSync,
            };
            setBlog(currentBlog);
            setPublishSync(latestPublishSync);
            setWpSync(latestWpSync || null);
          } catch (pubErr) {
            setErrorBanner(
              `Blog article generated and saved to My Outputs, but automatic ${PLATFORM_INFO[activePublishPlatform].shortLabel} push failed: ${
                pubErr instanceof Error ? pubErr.message : 'Unknown error'
              }`
            );
          }
        }
      }

      // Persist compact text/JSON metadata strictly under users/{uid}/outputs/{outputId}
      const taskType: OutputTaskType =
        selectedTasks.length === 1 ? selectedTasks[0] : 'multi_task';
      const title =
        (tasks.blog && currentBlog?.blogTitle) ||
        (tasks.report && currentReport?.title) ||
        (files.length === 1 ? files[0].name : `${files[0].name} + ${files.length - 1} more`);
      const summaryParts: string[] = [];
      if (tasks.blog && currentBlog?.wordpressExcerpt) {
        summaryParts.push(currentBlog.wordpressExcerpt);
      } else if (tasks.report && currentReport?.executiveSummary) {
        summaryParts.push(currentReport.executiveSummary);
      } else if (tasks.extract && currentExtraction?.documents?.[0]?.summary) {
        summaryParts.push(currentExtraction.documents[0].summary);
      } else if (mergePdfMeta?.totalPages) {
        summaryParts.push(`Combined ${files.length} document(s) into a ${mergePdfMeta.totalPages}-page PDF.`);
      } else if (exportedDataPdf) {
        summaryParts.push('Exported merged extraction & report summary PDF.');
      }

      const pdfSummary: PdfSummaryMeta | undefined =
        exportedDataPdf || mergePdfMeta
          ? {
              mergedDataExported: exportedDataPdf,
              combinedPdfExported: Boolean(mergePdfMeta),
              totalPages: mergePdfMeta?.totalPages,
              fileBreakdown: mergePdfMeta?.fileBreakdown,
            }
          : undefined;

      const savedOutputId = await saveUserOutput({
        userId: user.uid,
        title,
        taskType,
        summary: summaryParts.join(' '),
        sourceFiles: files.map((f) => f.name),
        tasksRun: selectedTasks,
        ruleCategory: tasks.blog ? currentBlog?.categoryLabel || blogCategory : '',
        ruleFile: tasks.blog ? currentBlog?.ruleFile || '' : '',
        extractionData: tasks.extract || tasks.report ? currentExtraction : undefined,
        reportData: tasks.report ? currentReport : undefined,
        blogData: tasks.blog ? currentBlog : undefined,
        pdfSummary,
        wordpressSync: latestWpSync,
        publishSync: latestPublishSync,
      });
      setActiveOutputId(savedOutputId);

      // Focus the most relevant result tab automatically
      if (tasks.blog && !tasks.extract && !tasks.report && !tasks.merge_pdfs) {
        setActiveTab('blog');
      } else if (tasks.merge_pdfs && !tasks.extract && !tasks.blog) {
        setActiveTab('pdf');
      } else if (tasks.extract) {
        setActiveTab('extract');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'An error occurred while running tasks.');
    } finally {
      setRunningTask(null);
      setIsRunningAll(false);
    }
  };

  const handleManualPublish = async (opts: {
    status: PublishPostStatus;
    slug?: string;
    featuredImageUrl?: string;
    dryRun: boolean;
    simulateError: SimulatedErrorMode;
  }) => {
    if (!user || !blog) return;
    const integration = publishingIntegrations[activePublishPlatform];
    if (!integration) {
      setPublishModalOpen(true);
      return;
    }
    setErrorBanner(null);
    try {
      const published = await publishBlogToPlatform(integration, blog, opts);
      setPublishSync(published.publishSync);
      setWpSync(published.wordpressSync || null);
      setBlog((prev) =>
        prev
          ? {
              ...prev,
              publishSync: published.publishSync,
              wordpressSync: published.wordpressSync || prev.wordpressSync,
            }
          : prev
      );
      if (activeOutputId) {
        await updateOutputPublishSync(
          user.uid,
          activeOutputId,
          published.publishSync,
          published.wordpressSync
        );
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : `Unable to publish to ${PLATFORM_INFO[activePublishPlatform].shortLabel}.`
      );
    }
  };

  const handleStartNewSession = () => {
    if (isRunningAll) return;
    setFiles([]);
    setActiveTab('overview');
    setExtractionFocus('');
    setBlogHeadline('');
    setBlogNotes('');
    setExtractionResult(null);
    setReport(null);
    setBlog(null);
    setCompletedTasks({});
    setErrorBanner(null);
    setActiveOutputId(null);
    setPublishSync(null);
    setWpSync(null);
    setPublishInspection(null);
    setCombinedTotalPages(null);
    setCombinedBreakdown([]);
    setMergedDataPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCombinedPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const handleOpenSavedOutput = (record: UserOutputRecord) => {
    setExtractionResult(record.extractionData || null);
    setReport(record.reportData || null);
    setBlog(record.blogData || null);
    setActiveOutputId(record.id);
    setPublishSync(record.publishSync || record.blogData?.publishSync || null);
    setWpSync(record.wordpressSync || record.blogData?.wordpressSync || null);
    setPublishInspection(null);
    if (record.blogData) {
      setActiveTab('blog');
    } else if (record.reportData) {
      setActiveTab('report');
    } else if (record.extractionData) {
      setActiveTab('extract');
    } else {
      setActiveTab('overview');
    }
  };

  const handleDeleteSavedOutput = async (record: UserOutputRecord) => {
    if (!user) return;
    setDeletingOutputId(record.id);
    setErrorBanner(null);
    try {
      await deleteUserOutput(user.uid, record.id);
      await loadHistoryPage(user.uid, historyPage, historyCursors);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete saved output.');
    } finally {
      setDeletingOutputId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        <div className="flex items-center gap-2 text-xs font-medium">
          <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          <span>Loading workspace...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <SignInScreen
          onSignIn={handleSignInButtonClick}
          onDirectSignIn={() => void triggerGooglePopupSignIn()}
          hasAcceptedLocally={hasAcceptedLocally}
          isSigningIn={isSigningIn}
          errorMessage={authError}
        />
        <TermsModal
          isOpen={termsAcceptModalOpen}
          mode="accept"
          isProceeding={isSigningIn}
          onAccept={() => void handleAcceptTermsAndProceed()}
          onClose={() => void handleDeclineTerms()}
        />
      </>
    );
  }

  const selectedTaskCount = Object.values(tasks).filter(Boolean).length;
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: Zone 1 (1-line brand) — Zone 2 (nav links) — Zone 3 (user + CTA) */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('overview');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          FolioDesk
        </a>

        <nav className="hidden lg:flex items-center gap-5 text-sm font-medium">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'extract', label: 'Extracted Data' },
              { id: 'report', label: 'Report' },
              { id: 'pdf', label: 'PDF Studio' },
              { id: 'blog', label: 'Blog Studio' },
              { id: 'history', label: 'My Outputs' },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`whitespace-nowrap shrink-0 border-b-2 py-1 text-sm transition-colors ${
                  isActive
                    ? 'border-blue-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-600">
            <span className="max-w-[160px] truncate">{user.displayName || user.email}</span>
          </div>

          <button
            type="button"
            onClick={() => setPublishModalOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Globe
              className={`h-3.5 w-3.5 ${
                publishingIntegrations[activePublishPlatform]
                  ? 'text-emerald-700'
                  : 'text-slate-500'
              }`}
            />
            <span>
              {publishingIntegrations[activePublishPlatform]
                ? `${PLATFORM_INFO[activePublishPlatform].shortLabel}${
                    globalDryRun || publishingIntegrations[activePublishPlatform]?.dryRun
                      ? ' (Dry Run)'
                      : ' Connected'
                  }`
                : 'Publishing'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>

          <button
            type="button"
            onClick={handleRunSelectedTasks}
            disabled={isRunningAll}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:px-4"
          >
            {isRunningAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {isRunningAll ? 'Processing...' : 'Run Selected Tasks'}
            </span>
            <span className="sm:hidden">{isRunningAll ? 'Running...' : 'Run'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (activeTab === 'help') {
                setActiveTab(lastWorkspaceTab);
              } else {
                setLastWorkspaceTab(activeTab);
                setActiveTab('help');
              }
            }}
            aria-label="Help & User Guide"
            aria-pressed={activeTab === 'help'}
            title="Help & User Guide"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              activeTab === 'help'
                ? 'border-blue-700 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Compact Tab Bar (mobile & tablet) */}
      <div className="flex lg:hidden items-center gap-2 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'extract', label: 'Extracted Data' },
            { id: 'report', label: 'Report' },
            { id: 'pdf', label: 'PDF Studio' },
            { id: 'blog', label: 'Blog Studio' },
            { id: 'history', label: 'My Outputs' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium ${
              activeTab === tab.id ? 'bg-slate-900 text-white' : 'text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Split Workspace */}
      <div className="flex flex-1 flex-col lg:flex-row">
        {/* Left Sidebar: Files & Things-to-Do Checklist */}
        <aside className="w-full shrink-0 border-b border-slate-200 bg-white lg:w-[340px] lg:border-b-0 lg:border-r">
          <div className="divide-y divide-slate-200">
            <div className="flex items-center justify-between gap-2 px-5 py-3">
              <span className="text-xs font-medium text-slate-500">Session</span>
              <button
                type="button"
                onClick={handleStartNewSession}
                disabled={isRunningAll}
                title="Clear queued files and current outputs to start a new session (saved and published outputs are preserved)"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5 text-slate-600" />
                <span>New</span>
              </button>
            </div>

            {/* 01. Source Files */}
            <section className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">01. Source Documents &amp; Files</h2>
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                >
                  Load sample
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files) handleAddFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`cursor-pointer rounded-lg border border-dashed px-4 py-5 text-center transition-colors ${
                  isDragging
                    ? 'border-blue-600 bg-blue-50/60'
                    : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
                }`}
              >
                <Upload className="mx-auto h-5 w-5 text-slate-500" />
                <p className="mt-2 text-xs font-medium text-slate-800">
                  Drop files here or click to browse
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  PDF, DOCX, MD, TXT, CSV, JSON, PNG, JPG · Max 10 MB/file
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.csv,.json,.html,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => {
                    if (e.target.files) handleAddFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>

              {files.length > 0 && (
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {files.map((item, idx) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-slate-900">{item.name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                          {item.ext.toUpperCase()} · {(item.size / 1024).toFixed(1)} KB
                          {item.pageCount ? ` · ${item.pageCount} pg` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveFile(idx, -1)}
                          disabled={idx === 0}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30"
                          aria-label={`Move ${item.name} up`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveFile(idx, 1)}
                          disabled={idx === files.length - 1}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30"
                          aria-label={`Move ${item.name} down`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveFile(item.id)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 02. Checkbox of Things to Do */}
            <section className="p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">02. Things to Do</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Select one or more tasks to execute on your uploaded files
                </p>
              </div>

              <div className="space-y-3">
                {/* Task 1: Extract Data */}
                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tasks.extract}
                      onChange={() => toggleTask('extract')}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="text-xs font-medium text-slate-800">
                      {TASK_LABELS.extract}
                    </span>
                  </label>
                  {tasks.extract && (
                    <input
                      type="text"
                      value={extractionFocus}
                      onChange={(e) => setExtractionFocus(e.target.value)}
                      placeholder="Optional focus (e.g. dates, quotes, metrics)"
                      className="ml-6 w-[calc(100%-1.5rem)] rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  )}
                </div>

                {/* Task 2: Generate Report */}
                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tasks.report}
                      onChange={() => toggleTask('report')}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="text-xs font-medium text-slate-800">
                      {TASK_LABELS.report}
                    </span>
                  </label>
                  {tasks.report && (
                    <div className="ml-6 flex items-center gap-1 rounded bg-slate-100 p-0.5">
                      {(
                        [
                          { id: 'executive', label: 'Executive' },
                          { id: 'analytical', label: 'Analytical' },
                          { id: 'comparison', label: 'Comparison' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setReportStyle(opt.id)}
                          className={`flex-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                            reportStyle === opt.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Task 3: Merge Data & Export PDF */}
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tasks.merge_data_pdf}
                    onChange={() => toggleTask('merge_data_pdf')}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span className="text-xs font-medium text-slate-800">
                    {TASK_LABELS.merge_data_pdf}
                  </span>
                </label>

                {/* Task 4: Merge PDFs & Combine Documents */}
                <div className="space-y-1.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tasks.merge_pdfs}
                      onChange={() => toggleTask('merge_pdfs')}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="text-xs font-medium text-slate-800">
                      {TASK_LABELS.merge_pdfs}
                    </span>
                  </label>
                  {tasks.merge_pdfs && (
                    <div className="ml-6 space-y-1 pt-0.5">
                      <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeCover}
                          onChange={(e) => setIncludeCover(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                        />
                        Include cover index page
                      </label>
                      <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeDividers}
                          onChange={(e) => setIncludeDividers(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                        />
                        Insert file divider pages
                      </label>
                    </div>
                  )}
                </div>

                {/* Task 5: Create Blog Article */}
                <div className="space-y-2.5">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tasks.blog}
                      onChange={() => toggleTask('blog')}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    <span className="text-xs font-medium text-slate-800">
                      {TASK_LABELS.blog}
                    </span>
                  </label>

                  {tasks.blog && (
                    <div className="ml-6 space-y-2.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="blog-category-select"
                            className="text-[11px] font-medium text-slate-600"
                          >
                            Blog Rule Category
                          </label>
                          <button
                            type="button"
                            onClick={() => setRulesModalOpen(true)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-800"
                          >
                            <BookOpen className="h-3 w-3" />
                            View rules
                          </button>
                        </div>
                        <select
                          id="blog-category-select"
                          value={blogCategory}
                          onChange={(e) => setBlogCategory(e.target.value as BlogCategoryId)}
                          className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                        >
                          <option value="food">Food &amp; Dining</option>
                          <option value="islamic">Islamic Lifestyle, Faith &amp; Community</option>
                          <option value="lifestyle">Lifestyle, Modern Living &amp; Travel</option>
                          <option value="tech_seo">Technology &amp; SEO</option>
                        </select>
                      </div>

                      <input
                        type="text"
                        value={blogHeadline}
                        onChange={(e) => setBlogHeadline(e.target.value)}
                        placeholder={
                          blogCategory === 'tech_seo'
                            ? 'Target H1 headline / topic (optional)'
                            : 'Angle or topic focus (optional)'
                        }
                        className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />

                      <input
                        type="text"
                        value={blogNotes}
                        onChange={(e) => setBlogNotes(e.target.value)}
                        placeholder="Additional editorial notes (optional)"
                        className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                      />

                      <div className="space-y-2 pt-0.5">
                        <label className="flex items-start gap-2 text-[11px] font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={searchSahafiun}
                            onChange={(e) => setSearchSahafiun(e.target.checked)}
                            className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                          />
                          <span>Cross-link related articles</span>
                        </label>

                        {searchSahafiun && (
                          <div className="ml-5 space-y-2 border-l border-slate-200 pl-2.5">
                            {/* Source-file upload option for cross-link article index */}
                            <div className="space-y-1.5">
                              <input
                                ref={crossLinkFileInputRef}
                                type="file"
                                accept=".txt,.md,.csv,.json,.xml"
                                onChange={(e) => {
                                  const picked = e.target.files?.[0] || null;
                                  e.target.value = '';
                                  if (!picked) return;
                                  if (picked.size > 5 * 1024 * 1024) {
                                    setErrorBanner('Cross-link source file cannot exceed 5 MB.');
                                    return;
                                  }
                                  setErrorBanner(null);
                                  setCrossLinkFile(picked);
                                  setUseBuiltInIndex(false);
                                }}
                                className="hidden"
                              />

                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[11px] text-slate-500">
                                  Source index file (.txt, .md, .csv, .json, .xml)
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => crossLinkFileInputRef.current?.click()}
                                    className="text-[11px] font-medium text-blue-700 hover:underline whitespace-nowrap"
                                  >
                                    {crossLinkFile ? 'Replace file' : 'Upload source file'}
                                  </button>
                                  {crossLinkFile && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCrossLinkFile(null);
                                      }}
                                      className="text-[11px] font-medium text-slate-500 hover:text-red-700 whitespace-nowrap"
                                    >
                                      Remove
                                    </button>
                                  )}
                                </div>
                              </div>

                              {crossLinkFile ? (
                                <p className="truncate rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                                  Custom: {crossLinkFile.name} ({(crossLinkFile.size / 1024).toFixed(1)} KB)
                                </p>
                              ) : (
                                <label className="flex items-start gap-2 text-[11px] text-slate-500 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={useBuiltInIndex}
                                    onChange={(e) => setUseBuiltInIndex(e.target.checked)}
                                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                  />
                                  <span>
                                    Use built-in index
                                    {sahafiunIndexCount !== null && sahafiunIndexCount > 0
                                      ? ` (${sahafiunIndexCount} articles)`
                                      : ''}
                                  </span>
                                </label>
                              )}
                            </div>

                            {/* Live sahafiun.com checkbox */}
                            <label className="flex items-start gap-2 text-[11px] text-slate-500 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checkLiveSite}
                                onChange={(e) => setCheckLiveSite(e.target.checked)}
                                className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                              />
                              <span>Also check live sahafiun.com for newer posts</span>
                            </label>

                            {/* Additional open live site checkbox + URL input */}
                            <div className="space-y-1.5">
                              <label className="flex items-start gap-2 text-[11px] text-slate-500 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checkCustomLiveSite}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setCheckCustomLiveSite(checked);
                                    if (checked && !crossLinkFile) {
                                      setUseBuiltInIndex(false);
                                    }
                                  }}
                                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                                />
                                <span>Check another live site</span>
                              </label>

                              {checkCustomLiveSite && (
                                <input
                                  type="url"
                                  value={customLiveSiteUrl}
                                  onChange={(e) => setCustomLiveSiteUrl(e.target.value)}
                                  placeholder="https://example.com"
                                  aria-label="Additional live site URL"
                                  className="ml-5 w-[calc(100%-1.25rem)] rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
                                />
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]">
                        <span className="truncate text-slate-600">
                          {(() => {
                            const activeRec = publishingIntegrations[activePublishPlatform];
                            const label = PLATFORM_INFO[activePublishPlatform].shortLabel;
                            if (!activeRec) {
                              return `Optional: connect ${label} / publishing API`;
                            }
                            return activeRec.autoPushDraft
                              ? `${label} auto-${activeRec.defaultStatus || 'draft'}: ${activeRec.siteHost}`
                              : `${label} ready: ${activeRec.siteHost}`;
                          })()}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPublishModalOpen(true)}
                          className="shrink-0 font-medium text-blue-700 hover:underline"
                        >
                          {publishingIntegrations[activePublishPlatform] ? 'Configure' : 'Connect'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleRunSelectedTasks}
                  disabled={isRunningAll}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50"
                >
                  {isRunningAll ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {isRunningAll
                    ? `Running: ${runningTask ? TASK_LABELS[runningTask] : 'Tasks'}...`
                    : `Run ${selectedTaskCount} Selected Task${selectedTaskCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </section>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <main className="flex-1 min-w-0 p-6 lg:p-8">
          <div className="mx-auto max-w-5xl space-y-6">
            {/* Unboxed Metadata & Live Execution Progress Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                <span>
                  {files.length} file{files.length === 1 ? '' : 's'} queued
                </span>
                <span aria-hidden="true">·</span>
                <span>{(totalBytes / 1024).toFixed(1)} KB total</span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedTaskCount} task{selectedTaskCount === 1 ? '' : 's'} selected
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                {(Object.keys(tasks) as TaskId[])
                  .filter((id) => tasks[id])
                  .map((id) => {
                    const isActive = runningTask === id;
                    const isDone = Boolean(completedTasks[id]);
                    return (
                      <span
                        key={id}
                        className={`inline-flex items-center gap-1.5 ${
                          isActive
                            ? 'font-semibold text-blue-700'
                            : isDone
                              ? 'font-medium text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {isActive && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {isDone && !isActive && <CheckCircle2 className="h-3.5 w-3.5" />}
                        <span>
                          {id === 'extract'
                            ? 'Extract'
                            : id === 'report'
                              ? 'Report'
                              : id === 'merge_data_pdf'
                                ? 'Data PDF'
                                : id === 'merge_pdfs'
                                  ? 'Merge PDFs'
                                  : 'Blog'}
                        </span>
                      </span>
                    );
                  })}
              </div>
            </div>

            {/* Error Banner */}
            {errorBanner && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                  <p className="leading-relaxed">{errorBanner}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="shrink-0 font-medium text-red-800 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Tab Views */}
            {activeTab === 'overview' && (
              <div className="space-y-8">
                {files.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-white px-8 py-14 text-center">
                    <FolderOpen className="mx-auto h-10 w-10 text-slate-400" />
                    <h1 className="mt-4 text-2xl font-bold text-slate-900 [text-wrap:balance]">
                      Analyze documents, merge PDFs, and publish category-grounded blogs
                    </h1>
                    <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
                      Upload PDFs, Word documents, Markdown, CSV, or images on the left. Check the
                      tasks you want to run—from structured data extraction and reporting to PDF
                      merging and blog generation grounded in your Markdown rule sets.
                    </p>
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Upload Documents
                      </button>
                      <button
                        type="button"
                        onClick={handleLoadSample}
                        className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Load Sample Press Release
                      </button>
                      <button
                        type="button"
                        onClick={() => setRulesModalOpen(true)}
                        className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        Inspect Blog Rule Files
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('history')}
                        className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      >
                        <History className="h-3.5 w-3.5" />
                        My Outputs
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <h1 className="text-2xl font-bold text-slate-900">Workspace Overview</h1>
                        <p className="mt-1 text-xs text-slate-500">
                          Review your queued source documents and jump to completed outputs
                        </p>
                      </div>
                    </div>

                    {/* Queued Files Preview Grid */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {files.map((item) => {
                        const docSummary = extractionResult?.documents.find(
                          (d) => d.fileName === item.name
                        );
                        return (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-200 bg-white p-5 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="truncate text-sm font-semibold text-slate-900">
                                {item.name}
                              </h3>
                              <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                                {item.ext.toUpperCase()} · {(item.size / 1024).toFixed(1)} KB
                              </span>
                            </div>

                            {docSummary ? (
                              <div className="space-y-2">
                                <p className="text-xs leading-relaxed text-slate-700">
                                  {docSummary.summary}
                                </p>
                                {docSummary.keyPoints.length > 0 && (
                                  <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
                                    {docSummary.keyPoints.slice(0, 3).map((kp, i) => (
                                      <li key={i}>{kp}</li>
                                    ))}
                                  </ul>
                                )}
                                {docSummary.detectedQuotes.length > 0 && (
                                  <p className="text-[11px] italic text-slate-600">
                                    "{docSummary.detectedQuotes[0].quote}" —{' '}
                                    {docSummary.detectedQuotes[0].speaker}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs leading-relaxed text-slate-600">
                                {item.previewText ||
                                  (item.pageCount
                                    ? `${item.pageCount}-page PDF ready for multimodal extraction and merging.`
                                    : 'Ready for analysis and processing.')}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Output Quick Links */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <button
                        type="button"
                        onClick={() => setActiveTab('extract')}
                        className="rounded-lg border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300"
                      >
                        <div className="text-xs font-semibold text-slate-900">Extracted Data</div>
                        <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {extractionResult ? extractionResult.items.length : '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {extractionResult ? 'Structured records ready' : 'Pending extraction'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('report')}
                        className="rounded-lg border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300"
                      >
                        <div className="text-xs font-semibold text-slate-900">Report Synthesis</div>
                        <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {report ? `${report.sections.length} sec` : '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {report ? report.reportStyle : 'Pending generation'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('pdf')}
                        className="rounded-lg border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300"
                      >
                        <div className="text-xs font-semibold text-slate-900">PDF Studio</div>
                        <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {mergedDataPdfUrl || combinedPdfUrl ? 'Ready' : '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Data export &amp; file merger
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('blog')}
                        className="rounded-lg border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300"
                      >
                        <div className="text-xs font-semibold text-slate-900">Blog Article</div>
                        <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {blog ? 'Ready' : '—'}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {blog ? blog.categoryLabel : 'Rule-grounded draft'}
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'extract' && (
              <ExtractedDataView
                extractionResult={extractionResult}
                isExtracting={runningTask === 'extract'}
                onExportMergedPdf={() =>
                  runMergedDataPdfExport(extractionResult, report)
                    .then(() => setActiveTab('pdf'))
                    .catch((e) => setErrorBanner(e instanceof Error ? e.message : 'PDF export error'))
                }
                isExportingPdf={runningTask === 'merge_data_pdf'}
              />
            )}

            {activeTab === 'report' && (
              <ReportView
                report={report}
                isGenerating={runningTask === 'report'}
                onExportMergedPdf={() =>
                  runMergedDataPdfExport(extractionResult, report)
                    .then(() => setActiveTab('pdf'))
                    .catch((e) => setErrorBanner(e instanceof Error ? e.message : 'PDF export error'))
                }
                isExportingPdf={runningTask === 'merge_data_pdf'}
              />
            )}

            {activeTab === 'pdf' && (
              <PdfStudioView
                files={files}
                onMoveFile={handleMoveFile}
                onUpdatePageRange={handleUpdatePageRange}
                includeCover={includeCover}
                onToggleCover={setIncludeCover}
                includeDividers={includeDividers}
                onToggleDividers={setIncludeDividers}
                extractionResult={extractionResult}
                report={report}
                mergedDataPdfUrl={mergedDataPdfUrl}
                isExportingDataPdf={runningTask === 'merge_data_pdf'}
                onGenerateDataPdf={() =>
                  runMergedDataPdfExport(extractionResult, report).catch((e) =>
                    setErrorBanner(e instanceof Error ? e.message : 'PDF export error')
                  )
                }
                combinedPdfUrl={combinedPdfUrl}
                combinedTotalPages={combinedTotalPages}
                combinedBreakdown={combinedBreakdown}
                isMergingPdfs={runningTask === 'merge_pdfs'}
                onMergePdfs={() =>
                  runMergePdfs().catch((e) =>
                    setErrorBanner(e instanceof Error ? e.message : 'PDF merge error')
                  )
                }
              />
            )}

            {activeTab === 'blog' && (
              <BlogStudioView
                blog={blog}
                isGenerating={runningTask === 'blog'}
                activePlatform={activePublishPlatform}
                integrations={publishingIntegrations}
                publishSync={publishSync}
                wpSync={wpSync}
                isPublishing={isPublishingPost}
                dryRun={globalDryRun}
                simulateError={simulateErrorMode}
                inspection={publishInspection}
                onChangePlatform={handleSelectPublishPlatform}
                onToggleDryRun={(enabled) => void handleToggleGlobalDryRun(enabled)}
                onChangeSimulateError={setSimulateErrorMode}
                onOpenRules={() => setRulesModalOpen(true)}
                onOpenPublishSettings={() => setPublishModalOpen(true)}
                onPublish={(opts) => void handleManualPublish(opts)}
                onPreviewPayload={(opts) => void handlePreviewPayload(opts)}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                items={historyItems}
                isLoading={historyLoading}
                pageNumber={historyPage}
                hasPrev={historyPage > 1}
                hasMore={historyHasMore}
                deletingId={deletingOutputId}
                onRefresh={() => void loadHistoryPage(user.uid, 1, [null])}
                onPrevPage={() => {
                  if (historyPage > 1) {
                    void loadHistoryPage(user.uid, historyPage - 1, historyCursors);
                  }
                }}
                onNextPage={() => {
                  if (historyHasMore) {
                    void loadHistoryPage(user.uid, historyPage + 1, historyCursors);
                  }
                }}
                onLoadOutput={handleOpenSavedOutput}
                onDeleteOutput={(rec) => void handleDeleteSavedOutput(rec)}
              />
            )}
            {activeTab === 'help' && (
              <HelpView onClose={() => setActiveTab(lastWorkspaceTab)} />
            )}
          </div>
        </main>
      </div>

      <footer className="border-t border-slate-200 bg-white px-6 py-3.5 text-xs text-slate-500">
        <div className="mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>FolioDesk · Authenticated Research &amp; Publishing Workbench</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                if (activeTab !== 'help') {
                  setLastWorkspaceTab(activeTab);
                }
                setActiveTab('help');
              }}
              className="font-medium text-slate-700 hover:text-slate-900 hover:underline"
            >
              Help &amp; Guide
            </button>
            <a
              href={TERMS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-blue-700 hover:underline"
            >
              Terms &amp; Conditions
            </a>
            <button
              type="button"
              onClick={() => setTermsViewModalOpen(true)}
              className="text-slate-600 hover:text-slate-900 hover:underline"
            >
              Quick view
            </button>
          </div>
        </div>
      </footer>

      <RulesModal
        isOpen={rulesModalOpen}
        onClose={() => setRulesModalOpen(false)}
        rules={blogRules}
        activeRuleId={blogCategory}
        onSelectRule={(id) => setBlogCategory(id)}
      />

      <TermsModal
        isOpen={termsViewModalOpen}
        mode="view"
        onClose={() => setTermsViewModalOpen(false)}
      />

      <PublishingSettingsModal
        isOpen={publishModalOpen}
        userId={user.uid}
        activePlatform={activePublishPlatform}
        integrations={publishingIntegrations}
        onSelectPlatform={handleSelectPublishPlatform}
        onClose={() => setPublishModalOpen(false)}
        onSaved={(platform, record) =>
          setPublishingIntegrations((prev) => {
            const next = { ...prev };
            if (record) {
              next[platform] = record;
            } else {
              delete next[platform];
            }
            return next;
          })
        }
      />
    </div>
  );
}
