# FolioDesk Help & User Guide

> Keep this file and `src/data/helpContent.ts` updated whenever major or minor features, workflows, limits, or publishing integrations change.

## 1. Account & Workspace Sessions
- **Sign in with Google**: Every user gets an isolated workspace. Accept the Terms & Conditions on first sign-in (returning users can click **Sign in directly**).
- **New Session (`New` button)**: Located at the top of the left sidebar above **01. Source Documents & Files**. Clears your current file queue and temporary results without deleting saved entries in **My Outputs** or already-published articles.
- **Help (`?` icon)**: Located in the top-right corner of the header. Opens the interactive **Help & User Guide** from anywhere in the workspace or sign-in screen.

## 2. 01. Source Documents & Files
- **Upload Files**: Drag and drop files or click the dropzone to browse. Supported formats: `.pdf`, `.docx`, `.txt`, `.md`, `.csv`, `.json`, `.html`, `.png`, `.jpg`, `.jpeg`, `.webp`.
- **Session Limits**: Up to **10 MB per file**, **15 files**, and **25 MB total** per session.
- **Load sample**: Click **Load sample** to load a sample document matching your currently selected Blog Rule Category.
- **Reorder & Remove**: Use the **Up / Down** arrow buttons to change processing and PDF merge order, or click the trash icon to remove a file.

## 3. 02. Things to Do (Tasks & Options)
Check one or more tasks in the sidebar, configure their options, and click **Run Selected Tasks**:

1. **Extract relevant data**
   - *Optional focus*: Enter specific targets such as `dates, quotes, pricing metrics` to guide extraction.
   - *Outputs*: Structured item inventory, cross-document consolidated records, per-document summaries, key points, and speaker quotes.
2. **Generate report from extracted information**
   - *Report Styles*: **Executive**, **Analytical**, or **Comparison**. Automatically runs extraction first if no extracted data exists yet.
3. **Merge data and export to PDF format**
   - Compiles extracted items, consolidated records, and report narrative into a paginated downloadable PDF (`merged-data-report.pdf`).
4. **Merge PDFs and combine documents into one file**
   - Combines queued PDFs, `.docx`, `.md`, `.txt`, `.csv`, and image files into one PDF (`combined-documents.pdf`).
   - *Options*: **Include cover index page** (table of contents), **Insert file divider pages**, and per-PDF **page ranges** (configured in PDF Studio, e.g. `1-3, 5`).
5. **Create a blog article from source material**
   - *Blog Rule Category*: Choose from **Food & Dining**, **Islamic Lifestyle, Faith & Community**, **Lifestyle, Modern Living & Travel**, or **Technology & SEO**. Click **View rules** to inspect the underlying Markdown rule files.
   - *Headline / Angle & Notes*: Optional topic focus and editorial instructions.
   - *Cross-link related articles*:
     - **Upload source file**: Upload a custom index (`.txt`, `.md`, `.csv`, `.json`, `.xml`, max 5 MB) to cross-link against your own archive.
     - **Use built-in index**: Uses the bundled article index when no custom index file is uploaded.
     - **Also check live sahafiun.com**: Queries live articles for newer matches.
     - **Check another live site**: Enter any public HTTPS site URL (`https://example.com`) to search for related cross-links.

## 4. Reviewing & Exporting Results
- **Overview**: Displays source document cards, quick summary previews, and output status tiles.
- **Extracted Data**: Live keyword search, category tabs, source-file filter dropdown, **Download CSV**, **Download JSON**, and **Export Merged PDF**.
- **Report**: Clean reading view with **Copy Markdown** and **Export Report PDF**.
- **PDF Studio**: Interactive **Merge Sequence & Page Ranges** controls alongside **Build Data PDF**, **Merge & Combine Files**, embedded PDF previews, page breakdown counts, and direct downloads.
- **Blog Studio**:
  - Toggle **Preview** vs **HTML Source**, inspect rule specs (**View Rules**), or click **Export HTML** to download a complete HTML package.
  - Copy individual outputs: **Blog Title**, **Excerpt** (target 140–160 chars), **Clean HTML Body**, **Social Media Post** (160 or 400 char cap), **Hashtags**, or **Verification & Source Grounding Audit**.
  - Review **Related Articles Cross-Link Search** to see which articles were hyperlinked inline versus listed as related candidates.

## 5. Multi-Platform Publishing, Sandbox Dry Run & API Inspector
Click **Publishing** in the top bar (or **Connect / Configure** in Blog Studio / sidebar) to manage per-user connections. Credentials are encrypted per-user in Firestore using AES-256-GCM; no app-level WordPress lock-in exists.

### Supported Platforms
- **WordPress (REST API v2)**: HTTPS Site URL, WordPress Username, Application Password (`Basic Auth`). Optional `functions.php` snippet provided in settings to register `foliodesk_*` social meta via `show_in_rest`.
- **Ghost (Admin REST API)**: HTTPS Ghost Admin API URL and Admin API Key (`{id}:{secret}`), automatically minting short-lived HS256 JWTs.
- **Webflow (CMS REST API v2)**: CMS Collection ID, Bearer API Token, and customizable field slug mapping (`name`, `slug`, `post-body`, `post-summary`, `main-image`).
- **Shopify (GraphQL Admin API)**: HTTPS Shop Domain, GraphQL Blog ID (`gid://shopify/Blog/...`), and Admin API Access Token (`X-Shopify-Access-Token`).
- **Beehiiv (Newsletter API v2)**: Publication ID (`pub_...`) and Bearer API Key (`Draft` -> `draft`, `Published` -> `confirmed`).
- **Hashnode (GraphQL API)**: Publication ID and Personal Access Token (converts HTML automatically to Markdown).
- **Blogger / Blogspot (Google API v3)**: Blogger Blog ID and Google OAuth 2.0 Access Token with the `https://www.googleapis.com/auth/blogger` scope.

### Dry Run / Sandbox Mode & API Request Inspector
- Toggle **Dry Run** in **Publishing Connections** or directly in **Blog Studio** to validate credentials, construct exact endpoints/masked headers/payloads, and simulate an 800ms publish response without a live account.
- Use **Preview Payload** or expand the **API Request Inspector** drawer to inspect exact `Endpoint`, `Headers` (tokens masked), `Request Payload`, and `Simulated / API Response`, or test error handling with **401**, **422**, and **429** error simulations.
- Use **Slug / Image** in Blog Studio to set a custom URL slug or HTTPS featured image URL before publishing, and check **Automatically push newly generated blog articles** in Publishing Connections to auto-push drafts or published posts right after blog generation.

## 6. My Outputs (Saved History)
- Automatically stores compact metadata and generated results (`Extracted Data`, `Report`, `Blog Article`, and publish sync metadata) privately under your account (20 items per page).
- Click **Open in Workspace** to restore a past run into the workspace tabs, or **Delete** to remove it. Large PDF binaries are generated in memory for download and are not stored in Firestore.
