/* Call scripts, read for the redesigned screen: what a page says, which
 * questions it asks, and the step-by-step walk "See it as an agent" uses.
 *
 * Read-only over the shared helpers (src/lib/script-pages.ts,
 * script-inputs.ts, script-variables.ts); nothing here changes a script or
 * talks to the server. The walk follows the same `nextPageId` rule the
 * agent's panel follows, so a choice in the preview leads where it would on
 * a live call. */
import { nextPageId, type ScriptPage } from '@/lib/script-pages';
import {
  SCRIPT_INPUT_KINDS,
  scriptEmbedsIn,
  scriptInputsIn,
  type ScriptInputNode,
} from '@/lib/script-inputs';
import { SCRIPT_VARIABLES, resolveScriptText, type ScriptVariableValues } from '@/lib/script-variables';

const TOKEN_PATTERN = /\{\{\s*([A-Za-z][A-Za-z0-9_]*\.[A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/** "{{Customer.FirstName}}" as "{customer's first name}" - how the outline shows a blank. */
export const tokensAsWords = (text: string): string =>
  String(text || '').replace(TOKEN_PATTERN, (_whole, token: string) => {
    const known = SCRIPT_VARIABLES.find((v) => v.token.toLowerCase() === token.toLowerCase());
    return `{${(known?.label || token).toLowerCase()}}`;
  });

const isBlockish = (node: any): boolean =>
  Boolean(
    node &&
      typeof node === 'object' &&
      typeof node.type === 'string' &&
      node.type !== 'link' &&
      Array.isArray(node.children),
  );

const textOf = (node: any): string => {
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'input' || node.type === 'embed') return '';
  if (typeof node.text === 'string') return node.text;
  return Array.isArray(node.children) ? node.children.map(textOf).join('') : '';
};

/** The paragraphs of a page body, as plain text. Questions and embedded pages
    are left out: they are listed on their own. */
export const pageParagraphs = (body: unknown): string[] => {
  const out: string[] = [];
  const walk = (nodes: unknown) => {
    (Array.isArray(nodes) ? nodes : []).forEach((node: any) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'input' || node.type === 'embed') return;
      if (Array.isArray(node.children) && node.children.some(isBlockish)) {
        walk(node.children);
        return;
      }
      const text = textOf(node).replace(/\s+/g, ' ').trim();
      if (text) out.push(text);
    });
  };
  walk(body);
  return out;
};

export const kindLabel = (input: ScriptInputNode): string => {
  if (input.kind === 'dropdown') return `Choose one: ${(input.options || []).join(' / ')}`;
  return SCRIPT_INPUT_KINDS.find((k) => k.kind === input.kind)?.hint || input.kind;
};

export const embedHost = (url: string): string => {
  try {
    return new URL(String(url).replace(TOKEN_PATTERN, 'x')).host || url;
  } catch {
    return url;
  }
};

export type PageSummary = {
  page: ScriptPage;
  index: number;
  title: string;
  paragraphs: string[];
  inputs: ScriptInputNode[];
  embeds: string[];
};

export const summarisePages = (pages: ScriptPage[]): PageSummary[] =>
  pages.map((page, index) => ({
    page,
    index,
    title: page.title || `Page ${index + 1}`,
    paragraphs: pageParagraphs(page.body),
    inputs: scriptInputsIn(page.body),
    embeds: scriptEmbedsIn(page.body).map((e) => e.url),
  }));

/** How many questions a script asks, across every page (one per answer key). */
export const questionCount = (pages: ScriptPage[]): number => scriptInputsIn(pages.map((p) => p.body)).length;

/* ---- the agent's walk ------------------------------------------------- */

export type WalkStep = {
  id: string;
  pageId: string;
  pageTitle: string;
  kind: 'say' | 'input' | 'choice';
  text: string;
  input?: ScriptInputNode;
  choices?: string[];
};

export type WalkAnswer = string | number | boolean;

const stepsOfPage = (page: ScriptPage, index: number, values: ScriptVariableValues): WalkStep[] => {
  const title = page.title || `Page ${index + 1}`;
  const steps: WalkStep[] = [];
  const said = pageParagraphs(page.body)
    .map((p) => resolveScriptText(p, values))
    .join(' ');
  const embeds = scriptEmbedsIn(page.body);
  /* Every page opens with what the agent reads, so each page is a step. */
  steps.push({
    id: `${page.id}:say`,
    pageId: page.id,
    pageTitle: title,
    kind: 'say',
    text:
      said ||
      (embeds.length
        ? `A web page opens beside the script (${embeds.map((e) => embedHost(e.url)).join(', ')}).`
        : 'This page has no text.'),
  });
  scriptInputsIn(page.body).forEach((input) =>
    steps.push({
      id: `${page.id}:in:${input.key}`,
      pageId: page.id,
      pageTitle: title,
      kind: 'input',
      text: input.label,
      input,
    }),
  );
  if (page.choices.length) {
    steps.push({
      id: `${page.id}:choice`,
      pageId: page.id,
      pageTitle: title,
      kind: 'choice',
      text: 'Pick what the customer said',
      choices: page.choices,
    });
  }
  return steps;
};

/** The steps of one pretend call, page by page along the route the answers
    so far take. A choice not yet made goes to the following page, the way
    Next does on the agent's panel. `loopsTo` names a page the route returns
    to, where the walk stops rather than going round forever. */
export const walkScript = (
  pages: ScriptPage[],
  answers: Record<string, WalkAnswer>,
  values: ScriptVariableValues,
): { steps: WalkStep[]; loopsTo: string | null } => {
  const steps: WalkStep[] = [];
  const seen = new Set<string>();
  let id: string | null = pages[0]?.id ?? null;
  let loopsTo: string | null = null;
  let guard = 0;
  while (id && guard < 60) {
    guard += 1;
    if (seen.has(id)) {
      loopsTo = id;
      break;
    }
    seen.add(id);
    const index = pages.findIndex((p) => p.id === id);
    if (index < 0) break;
    const page = pages[index];
    const own = stepsOfPage(page, index, values);
    steps.push(...own);
    const choiceStep = own.find((s) => s.kind === 'choice');
    const picked = choiceStep ? answers[choiceStep.id] : undefined;
    id = nextPageId(pages, page.id, { choice: typeof picked === 'string' ? picked : null });
  }
  return { steps, loopsTo };
};
