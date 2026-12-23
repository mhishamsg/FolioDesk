import type { PublishingPlatform } from '../types.ts';

export interface PlatformDisplayInfo {
  id: PublishingPlatform;
  label: string;
  shortLabel: string;
  authSchemeLabel: string;
  defaultStatusHint: string;
}

export const PLATFORM_INFO: Record<PublishingPlatform, PlatformDisplayInfo> = {
  wordpress: {
    id: 'wordpress',
    label: 'WordPress (REST API v2)',
    shortLabel: 'WordPress',
    authSchemeLabel: 'Application Password (Basic Auth)',
    defaultStatusHint: 'Drafts leave category Uncategorized unless edited in WP Admin.',
  },
  ghost: {
    id: 'ghost',
    label: 'Ghost (Admin REST API)',
    shortLabel: 'Ghost',
    authSchemeLabel: 'Admin API Key (HS256 JWT)',
    defaultStatusHint: 'Supports Draft and Published HTML posts with custom excerpt and tags.',
  },
  webflow: {
    id: 'webflow',
    label: 'Webflow (CMS REST API v2)',
    shortLabel: 'Webflow',
    authSchemeLabel: 'Bearer API Token',
    defaultStatusHint: 'Maps title, slug, HTML body, summary, and image to your CMS field slugs.',
  },
  shopify: {
    id: 'shopify',
    label: 'Shopify (GraphQL Admin API)',
    shortLabel: 'Shopify',
    authSchemeLabel: 'X-Shopify-Access-Token',
    defaultStatusHint: 'Publishes blog articles via 2025-01 GraphQL articleCreate mutation.',
  },
  beehiiv: {
    id: 'beehiiv',
    label: 'Beehiiv (Newsletter API v2)',
    shortLabel: 'Beehiiv',
    authSchemeLabel: 'Bearer API Key',
    defaultStatusHint: 'Maps Draft to draft and Published to confirmed newsletter posts.',
  },
  hashnode: {
    id: 'hashnode',
    label: 'Hashnode (GraphQL API)',
    shortLabel: 'Hashnode',
    authSchemeLabel: 'Personal Access Token',
    defaultStatusHint: 'Automatically converts HTML to Markdown for publishPost / createDraft.',
  },
  blogger: {
    id: 'blogger',
    label: 'Blogger / Blogspot (Google API v3)',
    shortLabel: 'Blogger',
    authSchemeLabel: 'Google OAuth 2.0 Bearer Token',
    defaultStatusHint: 'Requires a Google OAuth 2.0 access token with the https://www.googleapis.com/auth/blogger scope.',
  },
};

export const PLATFORM_LIST: PlatformDisplayInfo[] = [
  PLATFORM_INFO.wordpress,
  PLATFORM_INFO.ghost,
  PLATFORM_INFO.webflow,
  PLATFORM_INFO.shopify,
  PLATFORM_INFO.beehiiv,
  PLATFORM_INFO.hashnode,
  PLATFORM_INFO.blogger,
];
