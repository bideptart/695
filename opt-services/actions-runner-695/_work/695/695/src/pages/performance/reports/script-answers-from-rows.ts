/* Reports › Script Answers, built from the rows campaign-api returns.
 *
 * The screen was written for an aggregate "answers-report" the campaign
 * service never got. What is installed (gateway v4 POST
 * /api/campaign/call-script/answers-report -> campaign-api
 * call-script/answers, server/services-104/script-answers-report/
 * mcm-script-answers.cjs) answers one row per call that saved answers, and
 * its schema refuses any key but scriptId, campaignNumberIds, contactIds,
 * contactPhones, serviceIds, from, to and max_rows. So the screen asks for the
 * rows and the tallies are made here, against the script's own questions,
 * with the same arithmetic as Call scripts › Answers (answers-model.ts).
 * Pure: no React, no requests. */
import { questionScriptOf } from '@/lib/question-script';
import type { ReportQuestion, ScriptAnswersReport, ScriptHolder, ScriptQuestionKind } from '@/lib/script-answers-report';
import { answerText, questionsOf, withExtraKeys, type AnswerRow, type AnswersResult, type QKind } from '@/pages/auto-dialer/call-scripts/answers-model';

/** The most rows the route returns (its MAX_ROWS). */
export const ANSWER_ROWS_MAX = 2000;
/** Written answers listed per question, newest first. */
export const TEXT_SAMPLES = 25;

const KIND: Record<QKind, ScriptQuestionKind> = { bool: 'checkbox', choice: 'dropdown', number: 'number', date: 'text', text: 'text' };

const has = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && !v.trim());
const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** The campaign or queue a row was saved against. */
export const holderOf = (row: AnswerRow): ScriptHolder | null => {
  const id = String(row.service?.id || '').trim();
  if (!id) return null;
  const type = String(row.service?.type || '').toLowerCase().includes('queue') ? 'queue' : 'campaign';
  return { id, name: String(row.service?.name || '').trim() || id, type };
};

export const isRowsAnswer = (value: unknown): value is AnswersResult =>
  Boolean(value) && typeof value === 'object' && Array.isArray((value as any).rows) && !Array.isArray((value as any).questions);

/**
 * The aggregate the screen draws, from the rows. `via` narrows to one
 * campaign or queue (its id) the way the old request's campaignId / queueUuid
 * did; holders are counted over every row, so the picker keeps every choice.
 */
export const reportFromAnswerRows = (
  script: any,
  answer: AnswersResult,
  opts: { scriptId: string; via?: string | null },
): ScriptAnswersReport & { reach: 'company' | 'own'; source: 'rows' } => {
  const all = (answer.rows || []).filter((r) => !r.scriptId || String(r.scriptId) === opts.scriptId);
  const holders = new Map<string, ScriptHolder>();
  all.forEach((r) => {
    const h = holderOf(r);
    if (h && !holders.has(h.id)) holders.set(h.id, h);
  });
  const rows = opts.via ? all.filter((r) => holderOf(r)?.id === opts.via) : all;
  const asked = questionsOf(script, questionScriptOf(script));
  const known = new Set(asked.map((q) => q.key));
  const questions = withExtraKeys(asked, rows);
  const extraKeys = questions.filter((q) => !known.has(q.key)).map((q) => q.key);
  const withAnswers = rows.filter((r) => Object.values(r.answers || {}).some(has)).length;

  const out: ReportQuestion[] = asked.map((q) => {
    const given = rows.filter((r) => has(r.answers?.[q.key]));
    const answered = given.length;
    const base: ReportQuestion = {
      key: q.key,
      label: q.label,
      kind: KIND[q.kind],
      answered,
      unanswered: Math.max(0, rows.length - answered),
      answer_rate_percent: pctOf(answered, rows.length),
    };
    if (q.kind === 'choice' || q.kind === 'bool') {
      const offered = q.kind === 'bool' ? ['Yes', 'No'] : q.options;
      const counts = new Map<string, number>();
      offered.forEach((o) => counts.set(o, 0));
      given.forEach((r) => {
        const v = answerText(r.answers[q.key]);
        counts.set(v, (counts.get(v) || 0) + 1);
      });
      return {
        ...base,
        options: [...counts.entries()].map(([value, count]) => ({
          value,
          count,
          percent_of_answered: pctOf(count, answered),
          in_script: offered.includes(value),
        })),
      };
    }
    if (q.kind === 'number') {
      const nums = given.map((r) => Number(r.answers[q.key])).filter((n) => Number.isFinite(n));
      return {
        ...base,
        number: nums.length
          ? { min: Math.min(...nums), max: Math.max(...nums), avg: nums.reduce((a, b) => a + b, 0) / nums.length, count: nums.length }
          : null,
      };
    }
    return {
      ...base,
      text: {
        total: answered,
        samples: given.slice(0, TEXT_SAMPLES).map((r) => ({
          text: answerText(r.answers[q.key]),
          at: r.at,
          contact: r.contactName || r.contactPhone || null,
          agent: r.agent?.name || (r.agent?.extension ? `Ext ${r.agent.extension}` : null),
          call_id: r.id || null,
          via: holderOf(r)?.name || null,
        })),
      },
    };
  });

  return {
    script: { id: opts.scriptId, name: script?.name ?? null },
    from: answer.from || '',
    to: answer.to || '',
    holders: [...holders.values()],
    narrowed_to: opts.via ? [opts.via] : [],
    truncated: Boolean(answer.truncated),
    max_rows: Number(answer.max_rows) || ANSWER_ROWS_MAX,
    calls_with_script: rows.length,
    calls_with_answers: withAnswers,
    answer_rate_percent: pctOf(withAnswers, rows.length),
    questions: out,
    extra_keys: extraKeys,
    reach: answer.reach === 'own' ? 'own' : 'company',
    source: 'rows',
  };
};
