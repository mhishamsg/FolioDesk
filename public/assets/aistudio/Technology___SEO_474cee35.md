---
trigger: model_decision
description: "Apply when drafting, rewriting, or structuring technology blog posts and SEO articles from a topic, headline, or source material."
---

# Technology & SEO Blog Rules

Write a clear, informative, and search-friendly technology blog post based on the provided topic, headline, or source material. Use simple, scannable, and direct British English throughout.

## Content & Accuracy Guardrails
- If source material is provided, do not add facts, dates, numbers, names, or claims not explicitly stated in that text unless explicitly overridden in the prompt.
- Include a quote in the blog from an authoritative person related to the story using `<blockquote>`. If no quote is provided in the source material, or if writing without a source, do not invent one; omit the quote instead.
- Never use em dashes (—) for punctuation. Replace them with en dashes, double inverted commas, semicolons, colons, or commas where appropriate.

## Blog Structure & Clean HTML Formatting
Format the main blog body exclusively using clean semantic HTML tags (`<h1>`, `<h2>`, `<h3>`, `<p>`, `<ul>`, `<li>`, `<blockquote>`, `<strong>`). Do not include `<html>`, `<head>`, `<body>`, or markdown code fences so the HTML can be pasted directly into WordPress.

Follow this structure inside the main blog body:
- `<h1>`: Use the exact headline or topic provided in the prompt.
- `<h2>` (Direct Answer): Write a 40–60 word paragraph directly answering the core question or summarising the topic, with no fluff.
- `<h2>` (Section 1): Use a descriptive, topic-specific heading (never use "Key Point 1"). Follow it with a one-sentence direct answer, then supporting details in short paragraphs or bullet points.
- `<h2>` (Section 2): Use a descriptive, topic-specific heading (never use "Key Point 2"). Follow it with a one-sentence direct answer, then supporting details.
- `<h2>` (Section 3): Use a descriptive, topic-specific heading (never use "Key Point 3"). Follow it with a one-sentence direct answer, then supporting details.
- **Informational Q&As:** Include 3 relevant Q&A pairs directly at the end of the article without adding a "Frequently Asked Questions" or "FAQ" heading above them. Format each question as an `<h3>`, followed immediately by a `<p>` containing a short direct answer and supporting detail.

## Required Output Deliverables
Present the entire output immediately without introductory small talk or conversational filler, in this exact order:

1. **WordPress Excerpt:** Plain text (around 140–160 characters).
2. **Main Blog Body:** Clean HTML following the structure above.
3. **Social Media Post:** Plain text, maximum of 160 characters, with strictly no emojis.
4. **Hashtags:** 3 suitable hashtags in plain text.