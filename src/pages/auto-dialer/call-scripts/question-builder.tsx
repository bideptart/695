/* The question-script builder: the prototype's script editor (`scrScripts`
 * in edit mode - `.sech .qedit .qe1 .qe2`) grown into something anyone can
 * use without being shown: parts, steps with an answer type, answers to pick
 * from and the outcome each suggests, where the answer is saved, a note for
 * the agent, with a live preview of the agent's screen beside it.
 *
 * Saved through the same call-script/upsert route as every script, with only
 * the fields that route accepts (see src/lib/question-script.ts). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Eye,
  ListChecks,
  MessageSquareText,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getDispositions, upsertCallScript } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { SCRIPT_VARIABLES, unfillableTokens } from '@/lib/script-variables';
import {
  ANSWER_TYPES,
  CHECKABLE_DETAILS,
  MAX_HELP,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_SAVE_AS,
  MAX_TEXT,
  MAX_TITLE,
  exampleQuestionScript,
  freshId,
  normalizeQuestion,
  normalizeQuestionScript,
  questionScriptOf,
  questionScriptProblems,
  recordsAnswer,
  stepsOf,
  takenIds,
  toStoredScript,
  type QAnswerType,
  type QOption,
  type Question,
  type QuestionScript,
} from '@/lib/question-script';
import { Btn, Seg } from '../shared/cx';
import { dailMethodsArr } from './constants';
import { QuestionPreview } from './question-parts';
import './question-builder.css';

type Props = {
  isEdit: boolean;
  /* The stored row being changed, or a starter for a new script. */
  data: any;
  startAsTemplate?: boolean;
  handleClose: () => void;
};

const SAY_PLACEHOLDER = 'What the agent says, e.g. Greet {{Customer.FirstName}} and say who you are';
const ASK_PLACEHOLDER = 'The question, e.g. Is now a good time to talk?';

const QuestionBuilder = ({ isEdit, data, startAsTemplate = false, handleClose }: Props) => {
  const queryClient = useQueryClient();
  const loaded = useMemo(() => questionScriptOf(data), [data]);
  const wasPublished = isEdit && Boolean(loaded) && loaded?.status !== 'draft';

  const [name, setName] = useState(String(data?.name || ''));
  const [dialMethod, setDialMethod] = useState(String(data?.dialMethod || ''));
  const [description, setDescription] = useState(String(data?.description || ''));
  const [isTemplate, setIsTemplate] = useState(isEdit ? Boolean(data?.isTemplate) : startAsTemplate);
  const [qs, setQs] = useState<QuestionScript>(() => loaded || { version: 1, status: 'draft', sections: [] });
  const [submitted, setSubmitted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [view, setView] = useState<'build' | 'preview'>('build');
  const [focusId, setFocusId] = useState('');
  const textRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    if (!focusId) return;
    const el = textRefs.current[focusId] || (document.getElementById(`qb-${focusId}`) as HTMLInputElement | null);
    if (el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest' });
    }
    setFocusId('');
  }, [focusId, qs]);

  /* Outcome names, so "suggests an outcome" is a pick, not a guess. */
  const { data: outcomeNames = [] } = useQuery({
    queryKey: ['getDispositionsList'],
    queryFn: () => getDispositions({ page: 1, limit: 200 }),
    select: (res: any) =>
      Array.from(
        new Set<string>(
          (res?.data?.data?.result?.rows || [])
            .map((row: any) => String(row?.disposition?.name || '').trim())
            .filter(Boolean),
        ),
      ),
    refetchOnWindowFocus: false,
  });

  const scriptKind: 'campaign' | 'queue' = dialMethod === 'QUEUE' ? 'queue' : 'campaign';
  const variables = useMemo(
    () => SCRIPT_VARIABLES.filter((v) => v.availableOn.includes(scriptKind)),
    [scriptKind],
  );
  const steps = useMemo(() => stepsOf(qs), [qs]);
  const problems = useMemo(() => {
    const list = questionScriptProblems(qs).slice();
    if (!dialMethod) list.unshift({ id: 'dialMethod', message: 'Choose what the script is used for.' });
    if (!name.trim()) list.unshift({ id: 'name', message: 'Give the script a name.' });
    return list;
  }, [qs, name, dialMethod]);
  const problemFor = (id: string) => (submitted ? problems.filter((p) => p.id === id) : []);
  const unfillable = useMemo(
    () => unfillableTokens(steps.map((s) => ({ text: s.question.text })), scriptKind),
    [steps, scriptKind],
  );
  const savedNames = useMemo(
    () => Array.from(new Set(steps.map((s) => s.question.saveAs || '').filter(Boolean))),
    [steps],
  );

  /* ---- changes ---- */
  const update = (fn: (draft: QuestionScript) => void) =>
    setQs((prev) => {
      const next: QuestionScript = JSON.parse(JSON.stringify(prev));
      fn(next);
      return next;
    });
  const patchQuestion = (id: string, patch: Partial<Question>) =>
    update((d) =>
      d.sections.forEach((s) =>
        s.questions.forEach((q, i) => {
          if (q.id === id) s.questions[i] = { ...q, ...patch };
        }),
      ),
    );
  const setAnswerType = (q: Question, answer: QAnswerType) => {
    const next: Question = { ...q, answer };
    if (answer === 'choice' && q.answer !== 'choice') {
      next.options = q.answer === 'yesno' ? (q.options || []).map((o) => ({ ...o })) : [{ label: '' }, { label: '' }];
    } else if (answer === 'yesno') {
      next.options = normalizeQuestion({ answer: 'yesno', options: q.options }, q.id).options;
    } else {
      delete next.options;
    }
    if (answer === 'say') {
      delete next.required;
      delete next.saveAs;
    }
    if (answer === 'field' && !next.field) next.field = 'Customer.Email';
    if (answer !== 'field') delete next.field;
    patchQuestion(q.id, next);
  };
  const addSection = (title = '') => {
    const ids = takenIds(qs);
    const sid = freshId('s', ids);
    ids.add(sid);
    const qid = freshId('q', ids);
    update((d) =>
      d.sections.push({ id: sid, title, questions: [{ id: qid, text: '', answer: 'say' }] }),
    );
    setFocusId(`t-${sid}`);
  };
  const addQuestion = (sectionId: string, answer: QAnswerType) => {
    const qid = freshId('q', takenIds(qs));
    update((d) => {
      const s = d.sections.find((x) => x.id === sectionId);
      if (s) s.questions.push(normalizeQuestion({ id: qid, text: '', answer, options: answer === 'yesno' ? [] : undefined }, qid));
    });
    setFocusId(qid);
  };
  /* Up from the top of a part goes to the end of the part above; down from
     the bottom goes to the start of the part below. */
  const moveQuestion = (sectionIndex: number, index: number, dir: -1 | 1) =>
    update((d) => {
      const s = d.sections[sectionIndex];
      const target = index + dir;
      if (target >= 0 && target < s.questions.length) {
        [s.questions[index], s.questions[target]] = [s.questions[target], s.questions[index]];
        return;
      }
      const other = d.sections[sectionIndex + dir];
      if (!other) return;
      const [q] = s.questions.splice(index, 1);
      if (dir < 0) other.questions.push(q);
      else other.questions.unshift(q);
    });
  const removeQuestion = (sectionIndex: number, index: number) =>
    update((d) => {
      d.sections[sectionIndex].questions.splice(index, 1);
    });
  const moveSection = (index: number, dir: -1 | 1) =>
    update((d) => {
      const target = index + dir;
      if (target < 0 || target >= d.sections.length) return;
      [d.sections[index], d.sections[target]] = [d.sections[target], d.sections[index]];
    });
  const removeSection = (index: number) => {
    const s = qs.sections[index];
    if (
      s.questions.length &&
      !window.confirm(`Delete “${s.title || `Part ${index + 1}`}” and its ${s.questions.length === 1 ? 'step' : `${s.questions.length} steps`}?`)
    )
      return;
    update((d) => {
      d.sections.splice(index, 1);
    });
  };
  const insertDetail = (q: Question, token: string) => {
    const el = textRefs.current[q.id];
    const text = q.text || '';
    const at = el && typeof el.selectionStart === 'number' ? el.selectionStart : text.length;
    const insert = `{{${token}}}`;
    patchQuestion(q.id, { text: `${text.slice(0, at)}${insert}${text.slice(at)}`.slice(0, MAX_TEXT) });
    setFocusId(q.id);
  };

  /* ---- saving ---- */
  const { mutate, isPending } = useMutation({
    mutationKey: ['upsertCallScript'],
    mutationFn: upsertCallScript,
    onSuccess: (_res, variables: any) => {
      const status = questionScriptOf(variables)?.status;
      const left = questionScriptProblems(normalizeQuestionScript(questionScriptOf(variables))).length;
      handleAlert({
        text: variables?.isTemplate
          ? 'Template saved.'
          : status === 'published'
            ? wasPublished
              ? 'Saved. Agents see the change on their next call.'
              : 'Published. Campaigns that use it show it on their next call.'
            : wasPublished
              ? 'Unpublished — agents no longer see it.'
              : left
                ? `Saved as a draft. ${left === 1 ? 'One thing' : `${left} things`} to fix before it can be published.`
                : 'Saved as a draft.',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['getCallScript'] });
      queryClient.invalidateQueries({ queryKey: ['getCallScript-scripts'] });
      queryClient.invalidateQueries({ queryKey: ['getCallScript-templates'] });
      queryClient.invalidateQueries({ queryKey: ['getCallScriptDetail'] });
      handleClose();
    },
  });

  const save = (status: 'draft' | 'published') => {
    setSubmitted(true);
    const blocking =
      status === 'published' || isTemplate
        ? problems
        : problems.filter((p) => p.id === 'name' || p.id === 'dialMethod');
    if (blocking.length) {
      setView('build');
      const first = blocking.find((p) => p.id)?.id;
      if (first) window.setTimeout(() => document.getElementById(`qb-${first}`)?.scrollIntoView({ block: 'center' }), 0);
      return;
    }
    mutate({
      ...(isEdit && (data?._id || data?.uuid) ? { uuid: String(data?._id || data?.uuid) } : {}),
      name: name.trim(),
      dialMethod,
      description: description.trim(),
      isTemplate,
      script: toStoredScript({ ...qs, status }),
    });
  };

  /* ---- pieces ---- */
  const answerControls = (q: Question) => {
    if (q.answer !== 'choice' && q.answer !== 'yesno') return null;
    const options: QOption[] = q.answer === 'yesno' ? normalizeQuestion(q, q.id).options || [] : q.options || [];
    const setOption = (i: number, patch: Partial<QOption>) => {
      const next = options.map((o, j) => (j === i ? { ...o, ...patch } : o));
      patchQuestion(q.id, {
        options: next.map((o) => (o.outcome ? o : { label: o.label })),
      });
    };
    const outcomeSelect = (o: QOption, i: number) => {
      const choices = outcomeNames.includes(o.outcome || '') || !o.outcome ? outcomeNames : [o.outcome, ...outcomeNames];
      return choices.length ? (
        <select
          className="cx-inp qb-out"
          value={o.outcome || ''}
          aria-label={`Outcome “${o.label || `answer ${i + 1}`}” suggests`}
          onChange={(e) => setOption(i, { outcome: e.target.value || undefined })}
        >
          <option value="">No suggestion</option>
          {choices.map((n) => (
            <option key={n} value={n}>
              Suggests “{n}”
            </option>
          ))}
        </select>
      ) : (
        <input
          className="cx-inp qb-out"
          value={o.outcome || ''}
          maxLength={80}
          placeholder="Outcome it suggests (optional)"
          aria-label={`Outcome “${o.label || `answer ${i + 1}`}” suggests`}
          onChange={(e) => setOption(i, { outcome: e.target.value || undefined })}
        />
      );
    };
    return (
      <div className="qb-opts">
        <p className="qb-mini">
          {q.answer === 'choice' ? 'Answers the agent can tap' : 'The two answers'} — and, if you like, the outcome
          each one suggests at wrap-up
        </p>
        {options.map((o, i) => (
          <div className="qb-opt" key={`${q.id}-o${i}`}>
            {q.answer === 'choice' ? (
              <input
                className="cx-inp"
                value={o.label}
                maxLength={MAX_OPTION}
                placeholder={`Answer ${i + 1}`}
                aria-label={`Answer ${i + 1}`}
                onChange={(e) => setOption(i, { label: e.target.value })}
              />
            ) : (
              <span className="qb-optfixed">{o.label}</span>
            )}
            {outcomeSelect(o, i)}
            {q.answer === 'choice' ? (
              <button
                type="button"
                className="cx-ib"
                title="Remove this answer"
                aria-label={`Remove answer ${i + 1}`}
                disabled={options.length <= 2}
                onClick={() => patchQuestion(q.id, { options: options.filter((_, j) => j !== i) })}
              >
                <X className="cx-i" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ))}
        {q.answer === 'choice' && options.length < MAX_OPTIONS ? (
          <button
            type="button"
            className="qb-link"
            onClick={() => {
              patchQuestion(q.id, { options: [...options, { label: '' }] });
              window.setTimeout(() => {
                const inputs = document.querySelectorAll<HTMLInputElement>(`#qb-${q.id} .qb-opt input`);
                inputs[inputs.length - 1]?.focus();
              }, 0);
            }}
          >
            <Plus aria-hidden="true" /> Add an answer
          </button>
        ) : null}
      </div>
    );
  };

  const questionCard = (q: Question, si: number, qi: number, count: number) => {
    const own = problemFor(q.id);
    const records = recordsAnswer(q);
    const first = si === 0 && qi === 0;
    const last = si === qs.sections.length - 1 && qi === count - 1;
    const showHelp = q.help !== undefined;
    return (
      <div className={`qb-q${own.length ? ' bad' : ''}`} id={`qb-${q.id}`} key={q.id}>
        <div className="qb-q1">
          <span className="qb-qn" aria-hidden="true">
            {q.answer === 'say' ? <MessageSquareText /> : <ListChecks />}
          </span>
          <textarea
            ref={(el) => {
              textRefs.current[q.id] = el;
            }}
            className="cx-inp qb-text"
            rows={1}
            value={q.text}
            maxLength={MAX_TEXT}
            placeholder={q.answer === 'say' ? SAY_PLACEHOLDER : ASK_PLACEHOLDER}
            aria-label={q.answer === 'say' ? 'What the agent says' : 'The question'}
            onChange={(e) => patchQuestion(q.id, { text: e.target.value.replace(/\n/g, ' ') })}
          />
          <div className="qb-acts">
            <button type="button" className="cx-ib" title="Move up" aria-label="Move up" disabled={first} onClick={() => moveQuestion(si, qi, -1)}>
              <ArrowUp className="cx-i" aria-hidden="true" />
            </button>
            <button type="button" className="cx-ib" title="Move down" aria-label="Move down" disabled={last} onClick={() => moveQuestion(si, qi, 1)}>
              <ArrowDown className="cx-i" aria-hidden="true" />
            </button>
            <button type="button" className="cx-ib qb-del" title="Delete this step" aria-label="Delete this step" onClick={() => removeQuestion(si, qi)}>
              <Trash2 className="cx-i" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="qb-q2">
          <label>
            Answer
            <select className="cx-inp" value={q.answer} onChange={(e) => setAnswerType(q, e.target.value as QAnswerType)}>
              {ANSWER_TYPES.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {q.answer === 'field' ? (
            <label>
              Detail to check
              <select className="cx-inp" value={q.field || ''} onChange={(e) => patchQuestion(q.id, { field: e.target.value })}>
                {CHECKABLE_DETAILS.map((d) => (
                  <option key={d.token} value={d.token}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {records ? (
            <label>
              Save the answer as <span className="qb-opt-l">optional</span>
              <input
                className="cx-inp"
                list="qb-saved-names"
                value={q.saveAs || ''}
                maxLength={MAX_SAVE_AS}
                placeholder="e.g. Renewal interest"
                onChange={(e) => patchQuestion(q.id, { saveAs: e.target.value || undefined })}
              />
            </label>
          ) : null}
        </div>
        <p className="qb-typehint">{ANSWER_TYPES.find((t) => t.type === q.answer)?.hint}</p>
        {answerControls(q)}
        {showHelp ? (
          <label className="qb-helpin">
            Note for the agent <span className="qb-opt-l">shown under the step, never read out</span>
            <span className="qb-row">
              <input
                className="cx-inp"
                value={q.help || ''}
                maxLength={MAX_HELP}
                placeholder="e.g. If they say no, offer the 6-month plan"
                onChange={(e) => patchQuestion(q.id, { help: e.target.value })}
              />
              <button
                type="button"
                className="cx-ib"
                title="Remove the note"
                aria-label="Remove the note"
                onClick={() => patchQuestion(q.id, { help: undefined })}
              >
                <X className="cx-i" aria-hidden="true" />
              </button>
            </span>
          </label>
        ) : null}
        <div className="qb-q3">
          {records ? (
            <label className="qb-check">
              <input
                type="checkbox"
                checked={Boolean(q.required)}
                onChange={(e) => patchQuestion(q.id, { required: e.target.checked || undefined })}
              />
              Required — the call can’t be closed without an answer
            </label>
          ) : null}
          <span className="grow" />
          <select
            className="qb-insert"
            value=""
            aria-label="Insert a detail into the words"
            title="Drop in a detail that fills itself in on every call"
            onChange={(e) => e.target.value && insertDetail(q, e.target.value)}
          >
            <option value="">Insert a detail…</option>
            {variables.map((v) => (
              <option key={v.token} value={v.token}>
                {v.label}
              </option>
            ))}
          </select>
          {!showHelp ? (
            <button type="button" className="qb-link" onClick={() => patchQuestion(q.id, { help: '' })}>
              <Plus aria-hidden="true" /> Note for the agent
            </button>
          ) : null}
        </div>
        {own.map((p, i) => (
          <p className="qb-err" key={i}>
            {p.message}
          </p>
        ))}
      </div>
    );
  };

  const empty = (
    <div className="qb-empty">
      <ListChecks aria-hidden="true" />
      <b>Build the script one step at a time</b>
      <p>
        The agent sees one step at a time on the call: they read it, tap or type the answer, and press{' '}
        <b>Done — next</b>. Every answer is saved with the call.
      </p>
      <div className="qb-empty-acts">
        <Btn icon={Plus} tone="primary" onClick={() => addSection('Open')}>
          Add the first part
        </Btn>
        <Btn
          icon={Sparkles}
          onClick={() => {
            setQs({ ...exampleQuestionScript(), status: qs.status });
            if (!name.trim()) setName('Renewal — standard');
            if (!dialMethod) setDialMethod('PROGRESSIVE');
          }}
        >
          Start from an example
        </Btn>
      </div>
      <ol>
        <li>
          <b>Add a part</b> — a stage of the call, such as Open, Offer or Close.
        </li>
        <li>
          <b>Add steps to it</b> — words to say, or a question with the kind of answer you want: yes or no, a choice,
          a number, a date or a typed note.
        </li>
        <li>
          <b>Say where each answer goes</b> — a name to save it under, whether it’s required, and the outcome an answer
          suggests at wrap-up.
        </li>
      </ol>
    </div>
  );

  const help = (
    <div className={`qb-help${helpOpen ? ' open' : ''}`}>
      <button type="button" className="qb-help-h" aria-expanded={helpOpen} onClick={() => setHelpOpen((v) => !v)}>
        <BookOpen aria-hidden="true" />
        <b>How a question script works</b>
        {helpOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
      </button>
      {helpOpen ? (
        <div className="qb-help-b">
          <p>
            Each step is one thing the agent does on the call. Steps are grouped into <b>parts</b> (Open, Offer,
            Close…), which the agent sees above each step.
          </p>
          <ul>
            {ANSWER_TYPES.map((t) => (
              <li key={t.type}>
                <b>{t.label}.</b> {t.hint}
              </li>
            ))}
          </ul>
          <p>
            <b>Save the answer as</b> names the answer on the person’s record. Use the same name in other scripts and
            the answers land in the same place; leave it empty and the question’s own words are used. A name also keeps
            answers together if you reword the question later.
          </p>
          <p>
            <b>Required</b> questions must be answered before the agent can close the call. The agent may skip them for
            now, but wrap-up waits for them.
          </p>
          <p>
            <b>Suggests an outcome</b>: when that answer is given, wrap-up says “From the script answers, this looks like
            Sale” and offers it in one tap. If several answers suggest one, the last one the agent reached wins.
          </p>
          <p>
            <b>Insert a detail</b> drops in the customer’s name, the agent’s name and the like; each call fills them in.
          </p>
          <p>
            <b>Where answers go.</b> Answers are kept with the call and the person’s record when the agent saves the
            outcome. Until the campaign service update for script answers is installed, they are saved as one note on
            the call and the lead (“Script answers — Renewal interest: Yes; …”); after it, as separate answers that
            the Answers report can count.
          </p>
        </div>
      ) : null}
    </div>
  );

  const generalProblems = submitted ? problems.filter((p) => !p.id || p.id === 'name' || p.id === 'dialMethod') : [];
  const otherProblemCount = submitted ? problems.length - generalProblems.length : 0;
  const storedPublished = wasPublished;

  return (
    <div className="cx-scr-ed qb">
      <datalist id="qb-saved-names">
        {savedNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div className="qb-switch">
        <Seg
          label="Build or preview"
          value={view}
          onChange={setView}
          options={[
            { value: 'build', label: 'Build' },
            { value: 'preview', label: 'Preview as the agent' },
          ]}
        />
      </div>
      <div className={`qb-body show-${view}`}>
        <div className="qb-build">
          <div className="qb-meta">
            <label className={problemFor('name').length ? 'bad' : undefined}>
              Name
              <input
                id="qb-name"
                className="cx-inp"
                value={name}
                maxLength={50}
                placeholder="e.g. Renewal — standard"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className={problemFor('dialMethod').length ? 'bad' : undefined}>
              Used for
              <select id="qb-dialMethod" className="cx-inp" value={dialMethod} onChange={(e) => setDialMethod(e.target.value)}>
                <option value="">Choose…</option>
                {dailMethodsArr.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="wide">
              Description <span className="qb-opt-l">optional</span>
              <input
                className="cx-inp"
                value={description}
                maxLength={200}
                placeholder="What this script is for, in a line"
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>

          {qs.sections.length ? help : null}

          {qs.sections.length
            ? qs.sections.map((section, si) => {
                const own = problemFor(section.id);
                return (
                  <section className={`qb-sec${own.length ? ' bad' : ''}`} key={section.id} id={`qb-${section.id}`}>
                    <div className="qb-sech">
                      <span className="qb-secn">Part {si + 1}</span>
                      <input
                        id={`qb-t-${section.id}`}
                        className="cx-inp qb-secin"
                        value={section.title}
                        maxLength={MAX_TITLE}
                        placeholder="Name this part, e.g. Open"
                        aria-label={`Name of part ${si + 1}`}
                        onChange={(e) =>
                          update((d) => {
                            d.sections[si].title = e.target.value;
                          })
                        }
                      />
                      <div className="qb-acts">
                        <button type="button" className="cx-ib" title="Move part up" aria-label="Move part up" disabled={si === 0} onClick={() => moveSection(si, -1)}>
                          <ArrowUp className="cx-i" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="cx-ib"
                          title="Move part down"
                          aria-label="Move part down"
                          disabled={si === qs.sections.length - 1}
                          onClick={() => moveSection(si, 1)}
                        >
                          <ArrowDown className="cx-i" aria-hidden="true" />
                        </button>
                        <button type="button" className="cx-ib qb-del" title="Delete this part" aria-label="Delete this part" onClick={() => removeSection(si)}>
                          <Trash2 className="cx-i" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {section.questions.map((q, qi) => questionCard(q, si, qi, section.questions.length))}
                    {own.map((p, i) => (
                      <p className="qb-err" key={i}>
                        {p.message}
                      </p>
                    ))}
                    <div className="qb-adds">
                      <Btn small icon={ListChecks} onClick={() => addQuestion(section.id, 'yesno')}>
                        Add a question
                      </Btn>
                      <Btn small icon={MessageSquareText} onClick={() => addQuestion(section.id, 'say')}>
                        Add something to say
                      </Btn>
                    </div>
                  </section>
                );
              })
            : empty}

          {qs.sections.length ? (
            <Btn small icon={Plus} className="qb-addsec" onClick={() => addSection('')}>
              Add a part
            </Btn>
          ) : null}

          {unfillable.length ? (
            <p className="qb-warn">
              {unfillable.map((t) => `{{${t}}}`).join(', ')} {unfillable.length === 1 ? 'is' : 'are'} not something a{' '}
              {scriptKind === 'queue' ? 'queue' : 'campaign'} call can fill in, so it will read as a blank.
            </p>
          ) : null}

          <label className="qb-check qb-tpl">
            <input type="checkbox" checked={isTemplate} onChange={(e) => setIsTemplate(e.target.checked)} />
            Save as a template, a starting point for new scripts
          </label>
        </div>

        <aside className="qb-preview" aria-label="What the agent sees">
          <p className="qb-preview-h">
            <Eye aria-hidden="true" />
            <b>What the agent sees</b>
            <span>Updates as you type</span>
          </p>
          <QuestionPreview qs={qs} title={name.trim() || 'Untitled script'} showNote={false} />
          <p className="qb-preview-f">Sample details stand in for the customer. Nobody is called and nothing is saved.</p>
        </aside>
      </div>

      {generalProblems.length || otherProblemCount ? (
        <div className="qb-problems" role="alert">
          <b>Before {isTemplate ? 'saving' : 'publishing'}:</b>{' '}
          {[
            ...generalProblems.map((p) => p.message),
            ...(otherProblemCount ? [`${otherProblemCount === 1 ? 'one step needs' : `${otherProblemCount} things need`} fixing — marked in red`] : []),
          ].join(' · ')}
        </div>
      ) : null}

      <div className="cx-foot cx-scr-ed-foot qb-foot">
        <Btn disabled={isPending} onClick={handleClose}>
          Throw the changes away
        </Btn>
        <span className="qb-state">
          <PenLine aria-hidden="true" />
          {steps.length === 1 ? '1 step' : `${steps.length} steps`}
          {storedPublished ? ' · published' : ' · draft'}
        </span>
        <span className="grow" />
        {isTemplate ? (
          <Btn tone="primary" disabled={isPending} onClick={() => save('published')}>
            Save template
          </Btn>
        ) : wasPublished ? (
          <>
            <Btn disabled={isPending} onClick={() => save('draft')}>
              Unpublish
            </Btn>
            <Btn tone="primary" disabled={isPending} onClick={() => save('published')}>
              Save
            </Btn>
          </>
        ) : (
          <>
            <Btn disabled={isPending} onClick={() => save('draft')}>
              Save as a draft
            </Btn>
            <Btn tone="primary" disabled={isPending} onClick={() => save('published')}>
              Publish
            </Btn>
          </>
        )}
      </div>
    </div>
  );
};

export default QuestionBuilder;
