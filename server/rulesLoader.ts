import fs from 'fs';
import path from 'path';
import type { BlogCategoryId, BlogRuleSet } from '../src/types.ts';

interface RuleDefinition {
  id: BlogCategoryId;
  label: string;
  filename: string;
  fallbackDescription: string;
}

const RULE_DEFINITIONS: RuleDefinition[] = [
  {
    id: 'food',
    label: 'Food & Dining',
    filename: 'Food_b28780b9.md',
    fallbackDescription:
      'Engaging, informal food and culinary blog rules with halal and vegan sensitivity and strict grounding.',
  },
  {
    id: 'islamic',
    label: 'Islamic Lifestyle, Faith & Community',
    filename: 'Islamic_Lifestyle__Faith___Community_53b9e93c.md',
    fallbackDescription:
      'Warm, respectful blog rules for Islamic faith in daily life and Muslim community initiatives.',
  },
  {
    id: 'lifestyle',
    label: 'Lifestyle, Modern Living & Travel',
    filename: 'Lifestyle__Modern_Living___Travel_c3a6946c.md',
    fallbackDescription:
      'Relatable lifestyle and travel blog rules prioritizing halal-friendly, family-friendly, and mindful options.',
  },
  {
    id: 'tech_seo',
    label: 'Technology & SEO',
    filename: 'Technology___SEO_474cee35.md',
    fallbackDescription:
      'Search-friendly British English technology blog structure with direct-answer sections and Q&As.',
  },
];

function parseFrontmatter(raw: string): { description: string; body: string } {
  const match = raw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n([\s\S]*)$/);
  if (!match) {
    return { description: '', body: raw.trim() };
  }
  const frontmatter = match[1];
  const body = match[2].trim();
  const descMatch = frontmatter.match(/description:\s*"([^"]+)"/);
  return {
    description: descMatch ? descMatch[1] : '',
    body,
  };
}

export function loadAllBlogRules(): BlogRuleSet[] {
  const rulesDir = path.resolve(process.cwd(), 'public/assets/aistudio');
  return RULE_DEFINITIONS.map((def) => {
    const fullPath = path.join(rulesDir, def.filename);
    let raw = '';
    if (fs.existsSync(fullPath)) {
      raw = fs.readFileSync(fullPath, 'utf-8');
    }
    const parsed = parseFrontmatter(raw);
    return {
      id: def.id,
      label: def.label,
      description: parsed.description || def.fallbackDescription,
      filename: def.filename,
      content: parsed.body || def.fallbackDescription,
    };
  });
}

export function getBlogRuleById(id: BlogCategoryId): BlogRuleSet {
  const all = loadAllBlogRules();
  const found = all.find((r) => r.id === id);
  if (!found) {
    throw new Error(`Unknown blog rule category: ${id}`);
  }
  return found;
}
