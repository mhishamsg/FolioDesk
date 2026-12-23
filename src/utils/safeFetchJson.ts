/**
 * Reads an HTTP response safely without throwing raw SyntaxError when an upstream
 * proxy returns plain text or HTML (e.g., 504 "upstream request timeout", 502, or 429).
 */
export async function safeReadJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const looksLikeJson =
    contentType.includes('application/json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  let parsed: unknown = null;
  if (trimmed && looksLikeJson) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { error?: unknown; inspection?: unknown };
    if (!res.ok) {
      const err = new Error(
        typeof obj.error === 'string' && obj.error.trim() ? obj.error : fallbackError
      ) as Error & { inspection?: unknown };
      if (obj.inspection) {
        err.inspection = obj.inspection;
      }
      throw err;
    }
    return parsed as T;
  }

  if (res.status === 504 || /upstream request timeout/i.test(trimmed)) {
    throw new Error(
      'The server took too long to process this request and timed out. Please retry (smaller batches or concise source documents complete faster).'
    );
  }
  if (res.status === 502 || res.status === 503) {
    throw new Error('The server is temporarily unavailable or restarting. Please try again in a moment.');
  }
  if (res.status === 429) {
    throw new Error('Too many requests in a short window. Please wait a moment and try again.');
  }
  if (res.status === 413) {
    throw new Error('The uploaded files exceed the request size limit. Please upload smaller files.');
  }

  throw new Error(
    fallbackError + (res.status && !res.ok ? ` (HTTP ${res.status})` : '')
  );
}
