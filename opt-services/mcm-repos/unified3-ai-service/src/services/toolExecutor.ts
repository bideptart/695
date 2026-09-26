import type { customTools } from '../db/schema.js';

type CustomTool = typeof customTools.$inferSelect;

const TIMEOUT_MS = 8000;
const MAX_RESPONSE_CHARS = 4000;

// Admin-configured, but the arguments plugged into the URL/body come from
// the model — block the obvious private/loopback ranges so a tool can't be
// turned into an SSRF probe of the box this service runs on.
const BLOCKED_HOSTNAME_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^10\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
];

function isBlockedHostname(hostname: string): boolean {
  return BLOCKED_HOSTNAME_PATTERNS.some((pattern) => pattern.test(hostname));
}

export interface ToolExecutionResult {
  ok: boolean;
  content: string;
}

/**
 * Runs one model-requested tool call against its configured webhook. Never
 * throws — a failed call becomes a `{ ok: false }` result whose `content`
 * is fed back to the model as the tool's answer, so the assistant can tell
 * the visitor "I couldn't reach that" instead of the turn just dying.
 */
export async function executeCustomTool(tool: CustomTool, args: Record<string, unknown>): Promise<ToolExecutionResult> {
  let url: URL;
  try {
    url = new URL(tool.url);
  } catch {
    return { ok: false, content: 'This action is misconfigured (invalid URL).' };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, content: 'This action is misconfigured (unsupported URL scheme).' };
  }
  if (isBlockedHostname(url.hostname)) {
    return { ok: false, content: 'This action is misconfigured (target host is not allowed).' };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((tool.headers as Record<string, string> | null) ?? {}),
  };

  let body: string | undefined;
  if (tool.method === 'GET') {
    for (const [key, value] of Object.entries(args)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(args);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, { method: tool.method, headers, body, signal: controller.signal });
    const text = await response.text();
    const truncated = text.length > MAX_RESPONSE_CHARS ? `${text.slice(0, MAX_RESPONSE_CHARS)}… (truncated)` : text;

    if (!response.ok) {
      return { ok: false, content: `The action returned an error (HTTP ${response.status}): ${truncated}` };
    }
    return { ok: true, content: truncated || '(empty response)' };
  } catch (err) {
    const message = err instanceof Error && err.name === 'AbortError' ? 'The action timed out.' : 'The action failed to run.';
    return { ok: false, content: message };
  } finally {
    clearTimeout(timeout);
  }
}
