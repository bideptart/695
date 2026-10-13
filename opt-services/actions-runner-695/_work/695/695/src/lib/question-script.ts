/* Question scripts: a call script built as parts ("sections") of questions,
 * each with an answer type, walked one step at a time on the call screen.
 * The owner's campaigns-role prototype (`SCRIPTS[].sections[].items`).
 *
 * Where it is stored. campaign-api's call-script/upsert accepts `name`,
 * `script`, `dialMethod`, `uuid`, `client_uuid`, `isTemplate`, `description`
 * and nothing else (Joi refuses an unknown key). `script` must be an array of
 * objects and is stored as-is (a Mongoose Mixed path). So a question script
 * lives in `script` as:
 *
 *   [ { type: 'question-script', version: 1, status, sections: [...],
 *       children: [{ text: '' }] },
 *     { type: 'paragraph', children: [{ text: 'Open' }] }, ...   <- read-only
 *   ]
 *
 * The first node holds everything. The paragraphs after it are the same
 * script as plain text, so anything that only knows the older rich-text kind
 * still shows readable words instead of a blank. They are rebuilt on every
 * save and never read back. `status` lives inside the node because the
 * server refuses a top-level `status`.
 *
 * Answers. Every question that records something becomes an input
 * (script-inputs.ts) keyed by `questionKey`, so the existing answer
 * validation, the wrap-up's "Finish the script first" and the
 * `script_answers` save path all work unchanged. */

import {
  MAX_ANSWER_KEYS,
  keyFromLabel,
  type ScriptAnswers,
  type ScriptInputNode,
} from '@/lib/script-inputs';
import { resolveScriptText, type ScriptVariableValues } from '@/lib/script-variables';

export const QUESTION_SCRIPT_NODE = 'question-script';

export type QAnswerType = 'say' | 'yesno' | 'choice' | 'text' | 'number' | 'date' | 'field';

export const ANSWER_TYPES: Array<{ type: QAnswerType; label: string; hint: string }> = [
  { type: 'say', label: 'Read aloud — nothing to record', hint: 'Words the agent says. No answer is kept.' },
  { type: 'yesno', label: 'Yes or no', hint: 'Two buttons: Yes and No.' },
  { type: 'choice', label: 'Choose one answer', hint: 'A button for each answer you write.' },
  { type: 'text', label: 'Typed note', hint: 'A line the agent types.' },
  { type: 'number', label: 'A number', hint: 'An amount, a score, a quantity.' },
  { type: 'date', label: 'A date', hint: 'The agent picks a date.' },
  {
    type: 'field',
    label: 'Check a detail we already hold',
    hint: 'Shows a detail from the record; the agent confirms it or types the new one.',
  },
];

export const answerTypeLabel = (type: QAnswerType): string =>
  ANSWER_TYPES.find((t) => t.type === type)?.label || type;

/* Details a "check a detail" question can show. Only ones a call can fill
   (script-variables.ts) - a detail the screen cannot show cannot be checked. */
export const CHECKABLE_DETAILS: Array<{ token: string; label: string }> = [
  { token: 'Customer.Name', label: 'Name' },
  { token: 'Customer.Email', label: 'Email' },
  { token: 'Customer.Number', label: 'Phone number' },
];

export interface QOption {
  label: string;
  /* An outcome name. When this answer is given, the wrap-up says "this
     looks like <outcome>" and offers it in one tap. */
  outcome?: string;
}

export interface Question {
  id: string;
  text: string;
  answer: QAnswerType;
  options?: QOption[];
  required?: boolean;
  /* The name the answer is saved under on the person's record. */
  saveAs?: string;
  /* A line for the agent only, under the question. Never read out. */
  help?: string;
  /* For 'field': the detail to check, a script variable token. */
  field?: string;
}

export interface QSection {
  id: string;
  title: string;
  questions: Question[];
}

export interface QuestionScript {
  version: 1;
  status: 'draft' | 'published';
  sections: QSection[];
}

export const MAX_SECTIONS = 20;
export const MAX_QUESTIONS = 80;
export const MAX_OPTIONS = 12;
export const MAX_TEXT = 300;
export const MAX_HELP = 300;
export const MAX_OPTION = 60;
export const MAX_SAVE_AS = 60;
export const MAX_TITLE = 60;

const YES_NO = ['Yes', 'No'];

const clip = (value: unknown, max: number): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const isAnswerType = (value: unknown): value is QAnswerType =>
  ANSWER_TYPES.some((t) => t.type === value);

/* Option labels as written, blanks dropped; the yes/no pair is fixed. */
const cleanOptions = (answer: QAnswerType, raw: unknown): QOption[] => {
  const given = Array.isArray(raw) ? raw : [];
  const byLabel = (label: string) =>
    given.find((o: any) => clip(typeof o === 'string' ? o : o?.label, MAX_OPTION).toLowerCase() === label.toLowerCase());
  const withOutcome = (label: string, source: any): QOption => {
    const outcome = clip(source && typeof source === 'object' ? source.outcome : '', 80);
    return outcome ? { label, outcome } : { label };
  };
  if (answer === 'yesno') return YES_NO.map((label) => withOutcome(label, byLabel(label)));
  if (answer !== 'choice') return [];
  return given
    .map((o: any) => withOutcome(clip(typeof o === 'string' ? o : o?.label, MAX_OPTION), o))
    .slice(0, MAX_OPTIONS);
};

export const normalizeQuestion = (raw: any, fallbackId: string): Question => {
  const answer: QAnswerType = isAnswerType(raw?.answer) ? raw.answer : 'say';
  const q: Question = {
    id: clip(raw?.id, 32) || fallbackId,
    text: String(raw?.text ?? '').slice(0, MAX_TEXT),
    answer,
  };
  const options = cleanOptions(answer, raw?.options);
  if (options.length) q.options = options;
  if (answer !== 'say' && raw?.required) q.required = true;
  const saveAs = answer === 'say' ? '' : clip(raw?.saveAs, MAX_SAVE_AS);
  if (saveAs) q.saveAs = saveAs;
  const help = clip(raw?.help, MAX_HELP);
  if (help) q.help = help;
  if (answer === 'field') {
    const field = clip(raw?.field, 40);
    q.field = CHECKABLE_DETAILS.some((d) => d.token === field) ? field : CHECKABLE_DETAILS[1].token;
  }
  return q;
};

export const normalizeQuestionScript = (raw: any): QuestionScript => {
  const sections = (Array.isArray(raw?.sections) ? raw.sections : [])
    .filter((s: any) => s && typeof s === 'object')
    .slice(0, MAX_SECTIONS)
    .map(
      (s: any, si: number): QSection => ({
        id: clip(s.id, 32) || `s${si + 1}`,
        title: String(s.title ?? '').slice(0, MAX_TITLE),
        questions: (Array.isArray(s.questions) ? s.questions : [])
          .filter((q: any) => q && typeof q === 'object')
          .map((q: any, qi: number) => normalizeQuestion(q, `s${si + 1}q${qi + 1}`)),
      }),
    );
  return {
    version: 1,
    status: String(raw?.status || '').toLowerCase() === 'draft' ? 'draft' : 'published',
    sections,
  };
};

const scriptArrayOf = (row: any): unknown[] => {
  const raw = row?.script ?? row?.content;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

/* The question script a stored row holds, or null when it is the older
   rich-text kind (or anything else). */
export const questionScriptOf = (row: any): QuestionScript | null => {
  const node = scriptArrayOf(row).find(
    (n: any) => n && typeof n === 'object' && n.type === QUESTION_SCRIPT_NODE,
  );
  return node ? normalizeQuestionScript(node) : null;
};

export const isQuestionScriptRow = (row: any): boolean => Boolean(questionScriptOf(row));

/* Draft or published. A question script carries its own status; any other
   row says it on `status` (absent = published, see script-pages.ts). */
export const questionScriptPublished = (qs: QuestionScript): boolean => qs.status !== 'draft';

/* Tokens read as the words they stand for, for a line that is not filled
   in from a real call (an outline, a saved label). */
export const tokensToWords = (text: string): string =>
  String(text || '').replace(/\{\{\s*([A-Za-z]+)\.([A-Za-z]+)\s*\}\}/g, (_w, group: string, field: string) => {
    const words = field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return `{${group.toLowerCase()} ${words}}`;
  });

const plainLabel = (text: string): string =>
  tokensToWords(text)
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/* What the answer is saved under. A name typed in "Save the answer as" wins,
   so rewording the question does not move its answers; otherwise the
   question's own words. */
export const questionKey = (q: Question): string =>
  keyFromLabel(q.saveAs ? q.saveAs : plainLabel(q.text) || q.id);

export const questionLabel = (q: Question): string =>
  (q.saveAs || plainLabel(q.text) || 'Answer').slice(0, 80);

export const recordsAnswer = (q: Question): boolean => q.answer !== 'say';

export interface QStep {
  index: number;
  section: QSection;
  sectionIndex: number;
  question: Question;
}

export const stepsOf = (qs: QuestionScript | null): QStep[] => {
  const out: QStep[] = [];
  (qs?.sections || []).forEach((section, sectionIndex) =>
    section.questions.forEach((question) =>
      out.push({ index: out.length, section, sectionIndex, question }),
    ),
  );
  return out;
};

export const optionLabels = (q: Question): string[] =>
  q.answer === 'yesno' ? YES_NO : (q.options || []).map((o) => o.label).filter(Boolean);

/* The questions as inputs, for validation and the save. One per key: two
   questions cannot share a slot (the builder refuses that before saving). */
export const questionInputs = (qs: QuestionScript | null): ScriptInputNode[] => {
  const seen = new Set<string>();
  const out: ScriptInputNode[] = [];
  stepsOf(qs).forEach(({ question: q }) => {
    if (!recordsAnswer(q)) return;
    const key = questionKey(q);
    if (seen.has(key) || out.length >= MAX_ANSWER_KEYS) return;
    seen.add(key);
    const base = { type: 'input' as const, key, label: questionLabel(q), required: Boolean(q.required), children: [{ text: '' }] };
    if (q.answer === 'yesno' || q.answer === 'choice') {
      const options = optionLabels(q);
      if (!options.length) return;
      out.push({ ...base, kind: 'dropdown', options });
    } else if (q.answer === 'number') {
      out.push({ ...base, kind: 'number' });
    } else {
      out.push({ ...base, kind: 'text' });
    }
  });
  return out;
};

/* The script's words with the call's details in place. */
export const questionText = (q: Question, values: ScriptVariableValues): string =>
  resolveScriptText(q.text, values).replace(/\s+/g, ' ').trim();

/* "Check a detail": what the record holds now, from the call's details. */
export const detailValue = (q: Question, values: ScriptVariableValues): string =>
  String(values[String(q.field || '').toLowerCase()] || '').trim();

export const detailLabel = (q: Question): string =>
  CHECKABLE_DETAILS.find((d) => d.token === q.field)?.label || 'Detail';

export const STILL_RIGHT = 'Still right';
export const fieldConfirmed = (value: string): string => (value ? `${STILL_RIGHT}: ${value}` : STILL_RIGHT);
export const fieldChanged = (value: string): string => `Changed to: ${value}`;

export interface OutcomeSuggestion {
  outcome: string;
  question: string;
  answer: string;
}

/* The outcome the answers point to: of every answered question whose answer
   carries an outcome, the last one in script order wins - the further the
   call got, the more it says. Null when none does. */
export const suggestOutcome = (
  qs: QuestionScript | null,
  answers: ScriptAnswers | null | undefined,
): OutcomeSuggestion | null => {
  if (!qs || !answers) return null;
  let found: OutcomeSuggestion | null = null;
  stepsOf(qs).forEach(({ question: q }) => {
    if (q.answer !== 'yesno' && q.answer !== 'choice') return;
    const given = answers[questionKey(q)];
    if (given === undefined || given === null || given === '') return;
    const option = (q.options || []).find((o) => o.label === String(given) && o.outcome);
    if (option?.outcome) found = { outcome: option.outcome, question: questionLabel(q), answer: option.label };
  });
  return found;
};

export interface QProblem {
  /* The question or section it is about, so the builder can mark it. */
  id?: string;
  message: string;
}

/* Everything that stops a script being saved, in plain words. */
export const questionScriptProblems = (qs: QuestionScript): QProblem[] => {
  const problems: QProblem[] = [];
  const steps = stepsOf(qs);
  if (!qs.sections.length || !steps.length) {
    problems.push({ message: 'Add at least one question.' });
  }
  if (qs.sections.length > MAX_SECTIONS) problems.push({ message: `A script can have at most ${MAX_SECTIONS} parts.` });
  if (steps.length > MAX_QUESTIONS) problems.push({ message: `A script can have at most ${MAX_QUESTIONS} steps.` });
  const recorded = steps.filter((s) => recordsAnswer(s.question)).length;
  if (recorded > MAX_ANSWER_KEYS)
    problems.push({ message: `At most ${MAX_ANSWER_KEYS} questions can record an answer; this one has ${recorded}.` });
  const keys = new Map<string, string>();
  qs.sections.forEach((section, si) => {
    const where = section.title.trim() || `Part ${si + 1}`;
    if (!section.title.trim()) problems.push({ id: section.id, message: `Part ${si + 1} needs a name.` });
    if (!section.questions.length) problems.push({ id: section.id, message: `“${where}” has no questions yet.` });
    section.questions.forEach((q, qi) => {
      const label = `“${where}”, step ${qi + 1}`;
      if (!q.text.trim()) problems.push({ id: q.id, message: `${label} has no words.` });
      if (q.answer === 'choice') {
        const labels = (q.options || []).map((o) => o.label.trim());
        if (labels.some((l) => !l)) problems.push({ id: q.id, message: `${label} has an empty answer.` });
        if (labels.filter(Boolean).length < 2)
          problems.push({ id: q.id, message: `${label} needs at least two answers to choose from.` });
        const lower = labels.filter(Boolean).map((l) => l.toLowerCase());
        if (new Set(lower).size !== lower.length)
          problems.push({ id: q.id, message: `${label} offers the same answer twice.` });
      }
      if (recordsAnswer(q)) {
        const key = questionKey(q);
        const other = keys.get(key);
        if (other && other !== q.id)
          problems.push({
            id: q.id,
            message: `${label} saves to the same place as another question (“${questionLabel(q)}”). Give one of them a different “Save the answer as” name.`,
          });
        else keys.set(key, q.id);
      }
    });
  });
  return problems;
};

const paragraph = (text: string) => ({ type: 'paragraph', children: [{ text }] });

/* What is sent as `script`. Only plain values: no undefined, no empty
   objects (the server's Mixed path would drop them anyway). */
export const toStoredScript = (qs: QuestionScript): any[] => {
  const clean = normalizeQuestionScript(qs);
  const node = {
    type: QUESTION_SCRIPT_NODE,
    version: 1,
    status: clean.status,
    sections: clean.sections.map((s) => ({
      id: s.id,
      title: s.title.trim(),
      questions: s.questions.map((q) => JSON.parse(JSON.stringify({ ...q, text: q.text.trim() }))),
    })),
    children: [{ text: '' }],
  };
  const readable: any[] = [];
  clean.sections.forEach((s) => {
    readable.push(paragraph(s.title.trim() || 'Part'));
    s.questions.forEach((q, i) => {
      const how =
        q.answer === 'say'
          ? ''
          : q.answer === 'yesno' || q.answer === 'choice'
            ? ` (${optionLabels(q).join(' / ')})`
            : ` (${answerTypeLabel(q.answer).toLowerCase()})`;
      readable.push(paragraph(`${i + 1}. ${q.text.trim()}${how}`));
    });
  });
  return [node, ...readable];
};

/* ---- builder helpers ---- */

export const freshId = (prefix: string, taken: Set<string>): string => {
  let n = taken.size + 1;
  while (taken.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
};

export const takenIds = (qs: QuestionScript): Set<string> => {
  const ids = new Set<string>();
  qs.sections.forEach((s) => {
    ids.add(s.id);
    s.questions.forEach((q) => ids.add(q.id));
  });
  return ids;
};

export const blankQuestionScript = (): QuestionScript => ({ version: 1, status: 'draft', sections: [] });

/* The prototype's "Renewal — standard", with details that fill themselves in. */
export const exampleQuestionScript = (): QuestionScript => ({
  version: 1,
  status: 'draft',
  sections: [
    {
      id: 's1',
      title: 'Open',
      questions: [
        {
          id: 'q1',
          text: 'Greet, confirm you’re speaking to {{Customer.FirstName}} and say who you are.',
          answer: 'say',
        },
        {
          id: 'q2',
          text: 'Is now a good time?',
          answer: 'choice',
          options: [{ label: 'Yes' }, { label: 'Call back later', outcome: 'Interested — call back' }],
          help: 'If not, press Callback and book a time before moving on.',
        },
      ],
    },
    {
      id: 's2',
      title: 'Offer',
      questions: [
        {
          id: 'q3',
          text: 'Is this still the best email for you?',
          answer: 'field',
          field: 'Customer.Email',
          saveAs: 'Email check',
        },
        {
          id: 'q4',
          text: 'Interested in the 12-month renewal?',
          answer: 'choice',
          options: [
            { label: 'Yes', outcome: 'Sale' },
            { label: 'Maybe', outcome: 'Interested — call back' },
            { label: 'No', outcome: 'Not interested' },
          ],
          required: true,
          saveAs: 'Renewal interest',
        },
        { id: 'q5', text: 'Preferred start date', answer: 'date', saveAs: 'Start date' },
      ],
    },
    {
      id: 's3',
      title: 'Close',
      questions: [
        { id: 'q6', text: 'Pause the recording before any card details.', answer: 'say' },
        { id: 'q7', text: 'Confirm the next steps and the email they will get.', answer: 'say' },
      ],
    },
  ],
});

/* A short after-call survey: a number, a yes/no and a typed note. */
export const surveyQuestionScript = (): QuestionScript => ({
  version: 1,
  status: 'draft',
  sections: [
    {
      id: 's1',
      title: 'Open',
      questions: [
        {
          id: 'q1',
          text: 'Hi {{Customer.FirstName}}, it’s {{Agent.FirstName}} from {{Company.Name}}. Do you have two minutes for three quick questions?',
          answer: 'yesno',
          options: [{ label: 'Yes' }, { label: 'No', outcome: 'Not interested' }],
          help: 'If they say no, thank them and end the call.',
        },
      ],
    },
    {
      id: 's2',
      title: 'Questions',
      questions: [
        {
          id: 'q2',
          text: 'From 1 to 5, how happy are you with us?',
          answer: 'number',
          required: true,
          saveAs: 'CSAT',
          help: '5 is very happy.',
        },
        { id: 'q3', text: 'Would you recommend us to a friend?', answer: 'yesno', saveAs: 'Would recommend' },
        { id: 'q4', text: 'Is there anything we could do better?', answer: 'text', saveAs: 'Feedback' },
      ],
    },
    {
      id: 's3',
      title: 'Close',
      questions: [{ id: 'q5', text: 'Thank them for their time.', answer: 'say' }],
    },
  ],
});
