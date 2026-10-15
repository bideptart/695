/* Call scripts › Answers: what campaign-api's call-script/answers returns
 * (server/services-104/script-answers-report/mcm-script-answers.cjs) and the
 * arithmetic the page does on it. Pure: no React, no requests.
 *
 * The server returns one row per call that carried answers. The tallies are
 * made here, against the script's own questions, so a question nobody has
 * answered yet still shows (as 0) and an answer to a question the script no
 * longer asks is shown apart, never dropped. */
import { optionLabels, questionKey, questionLabel, stepsOf, type QuestionScript } from '@/lib/question-script';
import { pagesOf } from '@/lib/script-pages';
import { scriptInputsIn } from '@/lib/script-inputs';
import type { CsvCell } from '@/lib/csv-download';

export interface AnswerRow {
  id: string;
  at: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactId: string | null;
  campaignNumberId: string | null;
  source: string | null;
  service: { id: string | null; name: string | null; type: string | null };
  agent: { name: string | null; extension: string | null; uuid: string | null };
  outcome: string | null;
  scriptId: string | null;
  answers: Record<string, string | number | boolean | null>;
}

export interface AnswersResult {
  reach: 'company' | 'own';
  rows: AnswerRow[];
  total: number;
  truncated: boolean;
  max_rows: number;
  from: string | null;
  to: string | null;
}

export type QKind = 'choice' | 'bool' | 'number' | 'date' | 'text';

export interface QDesc {
  key: string;
  label: string;
  kind: QKind;
  options: string[];
  /* False for a key the script no longer asks. */
  inScript: boolean;
}

/* The questions a stored script asks, in order, whichever kind it is. */
export const questionsOf = (script: any, qs: QuestionScript | null): QDesc[] => {
  const out: QDesc[] = [];
  const seen = new Set<string>();
  if (qs) {
    stepsOf(qs).forEach(({ question: q }) => {
      if (q.answer === 'say') return;
      const key = questionKey(q);
      if (seen.has(key)) return;
      seen.add(key);
      const kind: QKind =
        q.answer === 'yesno' || q.answer === 'choice'
          ? 'choice'
          : q.answer === 'number'
            ? 'number'
            : q.answer === 'date'
              ? 'date'
              : 'text';
      out.push({ key, label: questionLabel(q), kind, options: kind === 'choice' ? optionLabels(q) : [], inScript: true });
    });
    return out;
  }
  scriptInputsIn(pagesOf(script).map((p) => p.body)).forEach((input) => {
    if (seen.has(input.key)) return;
    seen.add(input.key);
    const kind: QKind =
      input.kind === 'checkbox' ? 'bool' : input.kind === 'dropdown' ? 'choice' : input.kind === 'number' ? 'number' : 'text';
    out.push({ key: input.key, label: input.label, kind, options: input.options || [], inScript: true });
  });
  return out;
};

const humanKey = (key: string) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/* The script's questions, then any key the rows carry that it no longer asks. */
export const withExtraKeys = (questions: QDesc[], rows: AnswerRow[]): QDesc[] => {
  const known = new Set(questions.map((q) => q.key));
  const extra: QDesc[] = [];
  rows.forEach((r) =>
    Object.keys(r.answers || {}).forEach((k) => {
      if (known.has(k)) return;
      known.add(k);
      extra.push({ key: k, label: humanKey(k), kind: 'text', options: [], inScript: false });
    }),
  );
  return [...questions, ...extra];
};

export const answerText = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value).trim();
};

export interface Tally {
  q: QDesc;
  answered: number;
  calls: number;
  options?: Array<{ value: string; count: number; inScript: boolean }>;
  number?: { min: number; avg: number; max: number } | null;
  dates?: { first: string; last: string } | null;
  samples?: Array<{ text: string; at: string | null; who: string }>;
}

const has = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && !v.trim());

export const tallyOf = (q: QDesc, rows: AnswerRow[]): Tally => {
  const given = rows.filter((r) => has(r.answers?.[q.key]));
  const t: Tally = { q, answered: given.length, calls: rows.length };
  if (q.kind === 'choice' || q.kind === 'bool') {
    const counts = new Map<string, number>();
    const base = q.kind === 'bool' ? ['Yes', 'No'] : q.options;
    base.forEach((o) => counts.set(o, 0));
    given.forEach((r) => {
      const v = answerText(r.answers[q.key]);
      counts.set(v, (counts.get(v) || 0) + 1);
    });
    t.options = [...counts.entries()].map(([value, count]) => ({ value, count, inScript: base.includes(value) }));
  } else if (q.kind === 'number') {
    const nums = given.map((r) => Number(r.answers[q.key])).filter((n) => Number.isFinite(n));
    t.number = nums.length
      ? { min: Math.min(...nums), max: Math.max(...nums), avg: nums.reduce((a, b) => a + b, 0) / nums.length }
      : null;
  } else if (q.kind === 'date') {
    const days = given.map((r) => answerText(r.answers[q.key])).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).sort();
    t.dates = days.length ? { first: days[0], last: days[days.length - 1] } : null;
  } else {
    t.samples = given.slice(0, 5).map((r) => ({
      text: answerText(r.answers[q.key]),
      at: r.at,
      who: r.contactName || r.contactPhone || '',
    }));
  }
  return t;
};

export const pct = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—');

export const numText = (n: number): string => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toString());

/* Rows for one campaign: the campaign itself, or its queue - a campaign call
   wrapped up through the campaign's queue is saved against the queue. */
export const forCampaign = (rows: AnswerRow[], campaign: { _id?: string; queue?: string; name?: string } | null) => {
  if (!campaign) return rows;
  const ids = new Set([String(campaign._id || ''), String(campaign.queue || '')].filter(Boolean));
  const name = String(campaign.name || '').trim().toLowerCase();
  return rows.filter(
    (r) => (r.service?.id && ids.has(String(r.service.id))) || (name && String(r.service?.name || '').trim().toLowerCase() === name),
  );
};

export const CSV_HEAD_BASE = ['Date and time', 'Person', 'Number', 'Campaign', 'Agent', 'Outcome'];

export const csvRows = (rows: AnswerRow[], questions: QDesc[], when: (iso: string | null) => string): CsvCell[][] =>
  rows.map((r) => [
    when(r.at),
    r.contactName || '',
    r.contactPhone || '',
    r.service?.name || '',
    [r.agent?.name, r.agent?.extension ? `ext ${r.agent.extension}` : ''].filter(Boolean).join(' · '),
    r.outcome || '',
    ...questions.map((q) => answerText(r.answers?.[q.key])),
  ]);

/* A server without the route answers 404 through the gateway. */
export const isMissingRoute = (error: any): boolean => Number(error?.response?.status) === 404;

export const errorWords = (error: any): string =>
  String(error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || 'The answers could not be read.');
