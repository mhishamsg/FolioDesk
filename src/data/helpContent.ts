import type { PublishingPlatform } from '../types.ts';
import { PLATFORM_LIST, type PlatformDisplayInfo } from '../utils/publishingPlatforms.ts';

export interface HelpOptionDetail {
  name: string;
  description: string;
}

export interface HelpSectionItem {
  id: string;
  number: string;
  title: string;
  summary: string;
  steps: string[];
  options: HelpOptionDetail[];
  tips?: string[];
}

export interface PlatformGuideExtra {
  requiredFields: string;
  notes: string;
}

export const PLATFORM_GUIDE_EXTRAS: Record<PublishingPlatform, PlatformGuideExtra> = {
  wordpress: {
    requiredFields: 'HTTPS Site URL · WordPress Username · Application Password',
    notes:
      'Supports automatic Draft/Publish pushing and optional show_in_rest PHP snippet for foliodesk_* social meta fields.',
  },
  ghost: {
    requiredFields: 'HTTPS Ghost Admin API URL · Admin API Key ({id}:{secret})',
    notes:
      'Automatically signs short-lived HS256 JWTs on the server and sends HTML posts with custom excerpt and tags.',
  },
  webflow: {
    requiredFields: 'CMS Collection ID · Webflow Bearer API Token · Optional Field Slugs',
    notes:
      'Maps Title, Slug, HTML Body, Summary, and Image URL to your Webflow CMS slugs (defaults: name, slug, post-body, post-summary, main-image).',
  },
  shopify: {
    requiredFields: 'HTTPS Shop Domain · Blog ID (gid://shopify/Blog/...) · X-Shopify-Access-Token',
    notes:
      'Uses the 2025-01 Shopify GraphQL Admin API articleCreate mutation and surfaces both GraphQL errors and userErrors.',
  },
  beehiiv: {
    requiredFields: 'Publication ID (pub_...) · Beehiiv Bearer API Key',
    notes: 'Maps Draft to draft and Published to confirmed newsletter posts via REST API v2.',
  },
  hashnode: {
    requiredFields: 'Publication ID · Personal Access Token',
    notes:
      'Automatically converts HTML content into clean Markdown for Hashnode publishPost / createDraft GraphQL mutations.',
  },
  blogger: {
    requiredFields: 'Blogger Blog ID · Google OAuth 2.0 Access Token',
    notes:
      'Requires the https://www.googleapis.com/auth/blogger OAuth scope. Find your Blog ID in your Blogger URL after /blog/posts/.',
  },
};

export interface HelpPlatformEntry extends PlatformDisplayInfo {
  requiredFields: string;
  notes: string;
}

export const HELP_PLATFORMS: HelpPlatformEntry[] = PLATFORM_LIST.map((p) => ({
  ...p,
  ...PLATFORM_GUIDE_EXTRAS[p.id],
}));

export const HELP_SECTIONS: HelpSectionItem[] = [
  {
    id: 'getting-started',
    number: '01',
    title: 'Account, Sessions & Starting Fresh',
    summary:
      'Every signed-in user operates inside an isolated private workspace backed by encrypted credentials and personal history.',
    steps: [
      'Click Sign in with Google on the landing screen and review the Terms & Conditions modal on your first visit. Returning users can click "Sign in directly".',
      'Use the top navigation bar (Overview, Extracted Data, Report, PDF Studio, Blog Studio, My Outputs) to switch between your workspace views.',
      'Click the New button above "01. Source Documents & Files" at any time to clear queued files and active results without touching saved runs in My Outputs or already-published articles.',
      'Click the ? button in the top-right corner from any screen to open or return from this Help & User Guide.',
    ],
    options: [
      {
        name: 'New (Session button)',
        description:
          'Clears queued source files, active task checkmarks, and temporary previews so you can begin a clean batch.',
      },
      {
        name: 'Publishing button (Top bar)',
        description:
          'Shows your currently selected platform status (Connected or Dry Run) and opens the Publishing Connections settings modal.',
      },
      {
        name: 'Sign out',
        description:
          'Ends your session and clears in-memory files and temporary PDF previews from the browser.',
      },
    ],
  },
  {
    id: 'source-files',
    number: '02',
    title: 'Uploading & Ordering Source Documents',
    summary:
      'Queue PDFs, Word documents, plain text, spreadsheets, or images that serve as the single source of truth for every downstream task.',
    steps: [
      'Drag and drop files into the "01. Source Documents & Files" dropzone, or click it to browse your device.',
      'Need to test quickly? Click "Load sample" to queue a sample document tailored to the selected Blog Rule Category.',
      'Use the Up and Down arrows next to any queued file to adjust the order used when merging PDFs or processing files.',
      'Click the trash icon on a file row to remove it from the active queue before running tasks.',
    ],
    options: [
      {
        name: 'Supported file types',
        description: '.pdf, .docx, .txt, .md, .csv, .json, .html, .png, .jpg, .jpeg, and .webp.',
      },
      {
        name: 'Free-tier session limits',
        description: 'Maximum 10 MB per individual file, up to 15 files per session, and 25 MB total queue size.',
      },
      {
        name: 'Load sample',
        description:
          'Adds a realistic press-release or article source file matching your active Blog Rule Category.',
      },
    ],
  },
  {
    id: 'tasks-checklist',
    number: '03',
    title: 'Things to Do Checklist & Task Options',
    summary:
      'Select any combination of the five workflow tasks in the sidebar, fine-tune their options, and click Run Selected Tasks.',
    steps: [
      'Check one or more tasks under "02. Things to Do". Dependent steps (such as extraction before report generation) run automatically if needed.',
      'Configure optional task settings inline below each checked item (extraction focus, report style, cover/divider pages, or blog rules and cross-linking).',
      'Click "Run Selected Tasks" in the top-right header or at the bottom of the sidebar and monitor step progress in the status bar.',
    ],
    options: [
      {
        name: 'Extract relevant data',
        description:
          'Pulls structured records, consolidated cross-document facts, summaries, key points, and speaker quotes. Add an optional focus phrase (e.g. "dates, pricing, quotes").',
      },
      {
        name: 'Generate report from extracted information',
        description:
          'Synthesizes an editorial report in your chosen style: Executive (high-level brief), Analytical (deep breakdown), or Comparison (cross-document contrast).',
      },
      {
        name: 'Merge data and export to PDF format',
        description:
          'Compiles extracted tables, consolidated facts, and the generated report narrative into a paginated PDF ready for download.',
      },
      {
        name: 'Merge PDFs and combine documents into one file',
        description:
          'Combines queued PDFs, DOCX, Markdown, CSV, TXT, and images in exact queue order. Supports "Include cover index page" and "Insert file divider pages".',
      },
      {
        name: 'Create a blog article from source material',
        description:
          'Generates a rule-grounded blog article, excerpt, HTML body, social media post, hashtags/verification audit, and optional cross-links.',
      },
    ],
  },
  {
    id: 'blog-and-crosslinking',
    number: '04',
    title: 'Blog Categories, Rules & Cross-Linking',
    summary:
      'Ground every generated article in category-specific Markdown rules and enrich it with verified internal or external related links.',
    steps: [
      'Pick a Blog Rule Category: Food & Dining, Islamic Lifestyle, Faith & Community, Lifestyle, Modern Living & Travel, or Technology & SEO.',
      'Click "View rules" to inspect the exact Markdown editorial and SEO instructions applied to your selected category.',
      'Optionally enter a target headline/angle and extra editorial notes to steer tone or emphasis.',
      'Enable "Cross-link related articles" to inject relevant hyperlinked references into the article body from your uploaded index file, the built-in index, sahafiun.com, or any public HTTPS website you specify.',
    ],
    options: [
      {
        name: 'Upload source index file',
        description:
          'Upload a .txt, .md, .csv, .json, or .xml file (up to 5 MB) containing article titles and URLs from your own site.',
      },
      {
        name: 'Use built-in index',
        description:
          'Searches the bundled reference index when no custom index file is uploaded.',
      },
      {
        name: 'Also check live sahafiun.com',
        description:
          'Checks live posts on sahafiun.com in addition to your selected index.',
      },
      {
        name: 'Check another live site',
        description:
          'Enter any public HTTPS website URL (e.g. https://example.com) so FolioDesk checks its live posts for relevant cross-links.',
      },
    ],
  },
  {
    id: 'workspace-views',
    number: '05',
    title: 'Inspecting Outputs & Exporting Formats',
    summary:
      'Each completed task populates its dedicated studio tab with filtering, live previews, and one-click exports.',
    steps: [
      'Overview: Review per-file extraction summaries and click quick summary tiles to jump straight to any finished output.',
      'Extracted Data: Filter items by search query, category tab, or source file, then click Download CSV, Download JSON, or Export Merged PDF.',
      'Report: Read the formatted narrative, click Copy Markdown for instant pasting, or click Export Report PDF.',
      'PDF Studio: Adjust file order, enter per-PDF page ranges (for example "1-3, 5"), toggle cover/divider pages, preview both generated PDFs inline, and download.',
      'Blog Studio: Switch between rendered Preview and HTML Source, copy individual fields (Title, Excerpt, HTML Body, Social Post, Hashtags/Verification), review hyperlinked vs candidate cross-links, or click Export HTML.',
    ],
    options: [
      {
        name: 'Page range syntax (PDF Studio)',
        description:
          'Enter comma-separated pages or ranges such as "1-3, 5" on any PDF row to include only selected pages in the combined PDF.',
      },
      {
        name: 'Export HTML (Blog Studio)',
        description:
          'Downloads a single .html file containing the clean article HTML alongside title, excerpt, social copy, and verification metadata comments.',
      },
    ],
  },
  {
    id: 'publishing-and-sandbox',
    number: '06',
    title: 'Multi-Platform Publishing, Dry Run & API Inspector',
    summary:
      'Connect your own publishing destinations per user account—encrypted in Firestore across devices—or test any integration safely using Dry Run mode.',
    steps: [
      'Click Publishing in the header (or Connect / Configure in Blog Studio) and select your target platform from the dropdown.',
      'Enter your platform credentials (or toggle "Test / Sandbox Mode (Dry Run)" to save and test without live credentials), choose Default Publish Status (Draft or Published), and optionally enable automatic push after blog generation.',
      'Click "Test Connection / Preview Payload" inside settings—or "Preview Payload" in Blog Studio—to inspect the exact HTTP endpoint, masked headers, and REST/GraphQL payload before sending.',
      'In Blog Studio, use the publishing bar to switch platforms, toggle Draft/Published, override Slug or Featured Image URL under "Slug / Image", enable Dry Run, or simulate 401/422/429 error states inside the API Request Inspector.',
    ],
    options: [
      {
        name: 'Dry Run (Sandbox Mode)',
        description:
          'Validates required fields, builds the exact request payload, simulates an 800ms network call, and returns a sample post URL without calling the live provider.',
      },
      {
        name: 'API Request Inspector',
        description:
          'Collapsible drawer displaying the HTTP method, endpoint URL, masked authorization headers, full JSON/GraphQL request body, response payload, and error simulation selector (None, 401, 422, 429).',
      },
      {
        name: 'Per-user AES-256-GCM encryption',
        description:
          'Saved tokens and Application Passwords are encrypted server-side per user in Firestore—no app-wide site credentials are required.',
      },
    ],
  },
  {
    id: 'my-outputs',
    number: '07',
    title: 'My Outputs (Private Run History)',
    summary:
      'Review past extractions, reports, and blog drafts saved automatically under your account, and reload or remove runs at any time.',
    steps: [
      'Open the My Outputs tab to browse your saved runs (20 items per page, newest first).',
      'Click "Open in Workspace" on any entry to restore its extracted data, report, blog draft, and publishing sync metadata into the workspace tabs.',
      'Use Previous / Next pagination buttons or Refresh to reload the list, and click Delete to permanently remove an entry.',
    ],
    options: [
      {
        name: 'What is stored',
        description:
          'Structured JSON results, source filenames, category/rule references, and publishing sync status. Large PDF binaries are downloaded directly and never stored.',
      },
    ],
  },
];
