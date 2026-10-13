/* A question script as the agent walks it: the prototype's Script tab
 * (`scrDialer` › `.scr .sprog .steps2 .stp .stnav`) and its "See it as an
 * agent" walk (`scPrevModal`). One component for the call screen, the
 * scripts page preview and the builder's live preview, so what the admin
 * previews is exactly what the agent gets.
 *
 * It holds only where the agent is (the open step) and what is being typed.
 * Answers belong to the caller: on a call they live on the dialpad session,
 * so the wrap-up can save them; in a preview they live in the preview. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Info } from 'lucide-react';
import {
  STILL_RIGHT,
  detailLabel,
  detailValue,
  fieldChanged,
  fieldConfirmed,
  optionLabels,
  questionInputs,
  questionKey,
  questionText,
  recordsAnswer,
  stepsOf,
  tokensToWords,
  answerTypeLabel,
  type Question,
  type QuestionScript,
} from '@/lib/question-script';
import { MAX_TEXT_ANSWER, type ScriptAnswerValue, type ScriptAnswers } from '@/lib/script-inputs';
import type { ScriptVariableValues } from '@/lib/script-variables';
import './question-steps.css';

export type QuestionStepsMode = 'live' | 'readahead' | 'preview';

const shown = (value: ScriptAnswerValue | undefined): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
};

const hintFor = (q: Question): string => {
  if (q.answer === 'say') return 'Read aloud';
  if (q.answer === 'yesno' || q.answer === 'choice') return `Answer: ${optionLabels(q).join(' / ')}`;
  if (q.answer === 'field') return `Check: ${detailLabel(q)}`;
  return `Answer: ${answerTypeLabel(q.answer).replace(/^A /, '').replace(/^a /, '')}`;
};

/* The nearest ancestor that scrolls the steps. */
const scrollerOf = (el: HTMLElement | null): HTMLElement | null => {
  let node = el?.parentElement || null;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
    node = node.parentElement;
  }
  return null;
};

/* Scroll the open step into view above the pinned Back / Skip / Done row,
   which `scrollIntoView` does not know covers the bottom of the list. */
const bringIntoView = (step: HTMLElement | null, nav: HTMLElement | null) => {
  const scroller = scrollerOf(step);
  if (!step || !scroller) return;
  const box = scroller.getBoundingClientRect();
  const r = step.getBoundingClientRect();
  const bottomLimit = (nav ? Math.min(box.bottom, nav.getBoundingClientRect().top) : box.bottom) - 8;
  if (r.bottom > bottomLimit) scroller.scrollTop += Math.min(r.bottom - bottomLimit, r.top - box.top - 8);
  else if (r.top < box.top + 8) scroller.scrollTop -= box.top + 8 - r.top;
};

const QuestionSteps = ({
  title,
  qs,
  values,
  answers,
  onAnswer,
  mode,
  readAheadNote,
  resetKey,
  completeNote,
  className,
}: {
  title: ReactNode;
  qs: QuestionScript;
  values: ScriptVariableValues;
  answers: ScriptAnswers;
  /* `undefined` takes an answer back. */
  onAnswer: (key: string, value: ScriptAnswerValue | undefined) => void;
  mode: QuestionStepsMode;
  readAheadNote?: string;
  /* A new call (or a new preview) starts again at step 1. */
  resetKey: string;
  completeNote?: ReactNode;
  className?: string;
}) => {
  const steps = useMemo(() => stepsOf(qs), [qs]);
  const total = steps.length;
  const interactive = mode !== 'readahead';
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState('');
  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState('');
  const onRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setStep(0);
  }, [resetKey]);
  /* The builder can take steps away under the preview. */
  useEffect(() => {
    if (step > total) setStep(total);
  }, [step, total]);

  const current = interactive && step < total ? steps[step] : null;
  const currentKey = current ? questionKey(current.question) : '';

  /* Opening a step: the box starts from what was answered before (after Back). */
  useEffect(() => {
    setProblem('');
    setChanging(false);
    if (interactive && step > 0)
      window.requestAnimationFrame(() => bringIntoView(onRef.current || doneRef.current, navRef.current));
    const q = current?.question;
    if (!q) {
      setDraft('');
      return;
    }
    const prior = answers[questionKey(q)];
    if (q.answer === 'field') {
      const text = shown(prior);
      setDraft(text.startsWith('Changed to: ') ? text.slice('Changed to: '.length) : '');
    } else if (q.answer === 'text' || q.answer === 'number' || q.answer === 'date') {
      setDraft(shown(prior));
    } else setDraft('');
    // Only when the open step changes.
  }, [step, current?.question.id, resetKey]);

  const required = useMemo(() => questionInputs(qs).filter((input) => input.required), [qs]);
  const missing = required.filter((input) => {
    const v = answers[input.key];
    return v === undefined || v === null || (typeof v === 'string' && !v.trim());
  });
  const answeredCount = useMemo(
    () =>
      steps.filter(({ question: q }) => {
        if (!recordsAnswer(q)) return false;
        const v = answers[questionKey(q)];
        return v !== undefined && v !== null && v !== '';
      }).length,
    [steps, answers],
  );

  const advance = () => setStep((s) => Math.min(total, s + 1));
  const answerAndGo = (value: ScriptAnswerValue) => {
    if (!current) return;
    onAnswer(currentKey, value);
    setProblem('');
    advance();
  };

  const done = () => {
    if (!current) return;
    const q = current.question;
    const prior = answers[currentKey];
    const has = prior !== undefined && prior !== null && prior !== '';
    if (q.answer === 'say') return advance();
    if (q.answer === 'yesno' || q.answer === 'choice') {
      if (!has) return setProblem('Pick an answer first — or press Skip step.');
      return advance();
    }
    if (q.answer === 'field') {
      if (changing || !detailValue(q, values)) {
        const text = draft.trim();
        if (!text) return setProblem('Type the new detail first — or press Skip step.');
        return answerAndGo(fieldChanged(text).slice(0, MAX_TEXT_ANSWER));
      }
      if (!has) return setProblem(`Press “${STILL_RIGHT}” or “Changed” first — or Skip step.`);
      return advance();
    }
    const text = draft.trim();
    if (!text) {
      if (has) return advance();
      return setProblem('Type the answer first — or press Skip step.');
    }
    if (q.answer === 'number') {
      const n = Number(text);
      if (!Number.isFinite(n)) return setProblem('That is not a number.');
      return answerAndGo(n);
    }
    if (q.answer === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(text)) return setProblem('Pick a date.');
    if (text.length > MAX_TEXT_ANSWER) return setProblem(`Keep it under ${MAX_TEXT_ANSWER} characters.`);
    return answerAndGo(text);
  };

  const controls = (q: Question) => {
    const key = questionKey(q);
    const value = answers[key];
    if (q.answer === 'yesno' || q.answer === 'choice') {
      return (
        <div className="qsx-opts" role="group" aria-label="Answers">
          {optionLabels(q).map((label) => (
            <button
              key={label}
              type="button"
              className={`qsx-chip${value === label ? ' on' : ''}`}
              aria-pressed={value === label}
              onClick={() => answerAndGo(label)}
            >
              {label}
            </button>
          ))}
        </div>
      );
    }
    if (q.answer === 'field') {
      const held = detailValue(q, values);
      return (
        <div className="qsx-field">
          <div className="qsx-opts">
            <span className="qsx-held" title={`${detailLabel(q)} on the record`}>
              {held || `No ${detailLabel(q).toLowerCase()} on the record`}
            </span>
            {held ? (
              <>
                <button
                  type="button"
                  className={`qsx-chip${!changing && String(value || '').startsWith(STILL_RIGHT) ? ' on' : ''}`}
                  onClick={() => answerAndGo(fieldConfirmed(held))}
                >
                  {STILL_RIGHT}
                </button>
                <button
                  type="button"
                  className={`qsx-chip${changing ? ' on' : ''}`}
                  onClick={() => {
                    setChanging(true);
                    setProblem('');
                    window.setTimeout(() => inputRef.current?.focus(), 0);
                  }}
                >
                  Changed
                </button>
              </>
            ) : null}
          </div>
          {changing || !held ? (
            <input
              ref={inputRef}
              className="qsx-in"
              value={draft}
              maxLength={MAX_TEXT_ANSWER}
              placeholder={`The ${detailLabel(q).toLowerCase()} they give you`}
              aria-label={`New ${detailLabel(q).toLowerCase()}`}
              onChange={(e) => {
                setDraft(e.target.value);
                setProblem('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') done();
              }}
            />
          ) : null}
        </div>
      );
    }
    if (q.answer === 'text' || q.answer === 'number' || q.answer === 'date') {
      return (
        <input
          ref={inputRef}
          className="qsx-in"
          type={q.answer === 'text' ? 'text' : q.answer}
          inputMode={q.answer === 'number' ? 'decimal' : undefined}
          value={draft}
          maxLength={q.answer === 'text' ? MAX_TEXT_ANSWER : undefined}
          placeholder={q.answer === 'number' ? 'A number' : q.answer === 'text' ? 'Type what they say' : undefined}
          aria-label={tokensToWords(q.text) || 'Answer'}
          onChange={(e) => {
            setDraft(e.target.value);
            setProblem('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') done();
          }}
        />
      );
    }
    return null;
  };

  const complete = interactive && total > 0 && step >= total;
  return (
    <div className={`qsx${interactive ? ' int' : ''}${className ? ` ${className}` : ''}`}>
      <div className="qsx-h">
        <b>{title}</b>
        <span>{!total ? 'No steps yet' : complete ? 'Complete' : interactive ? `Step ${step + 1} of ${total}` : `${total} steps`}</span>
      </div>
      <div className="qsx-prog" aria-hidden="true">
        <i style={{ width: `${total ? (Math.min(step, total) / total) * 100 : 0}%` }} />
      </div>
      {mode === 'readahead' && readAheadNote ? <p className="qsx-note">{readAheadNote}</p> : null}
      {!total ? <p className="qsx-none">This script has no questions yet.</p> : null}
      <div className="qsx-steps">
        {steps.map(({ question: q, section, sectionIndex, index }) => {
          const on = interactive && index === step;
          const key = questionKey(q);
          const value = answers[key];
          const answered = value !== undefined && value !== null && value !== '';
          const passed = interactive && index < step;
          const words = questionText(q, values) || (q.text.trim() ? '' : '(no words yet)');
          return (
            <div
              key={`${q.id}-${index}`}
              ref={on ? onRef : undefined}
              className={`qsx-stp${on ? ' on' : ''}${passed ? ' done' : ''}`}
              onClick={(e) => {
                if (!interactive || on) return;
                if ((e.target as HTMLElement).closest('button,input')) return;
                setStep(index);
              }}
            >
              <div className="qsx-stn">{passed && (answered || q.answer === 'say') ? <Check aria-hidden="true" /> : index + 1}</div>
              <div className="qsx-stb">
                <small>{section.title || `Part ${sectionIndex + 1}`}</small>
                <b className={q.answer === 'say' ? 'say' : undefined}>{words}</b>
                {on ? (
                  <>
                    {q.help ? (
                      <span className="qsx-help">
                        <Info aria-hidden="true" />
                        {q.help}
                      </span>
                    ) : null}
                    {controls(q)}
                    {problem ? (
                      <span className="qsx-problem" role="alert">
                        {problem}
                      </span>
                    ) : null}
                    {q.saveAs || q.required ? (
                      <div className="qsx-tags">
                        {q.saveAs ? <span className="qsx-tag acc">Saves to: {q.saveAs}</span> : null}
                        {q.required ? <span className="qsx-tag warn">Required</span> : null}
                      </div>
                    ) : null}
                  </>
                ) : passed && recordsAnswer(q) ? (
                  answered ? (
                    <span className="qsx-tag ok">{shown(value)}</span>
                  ) : (
                    <span className={`qsx-tag${q.required ? ' warn' : ''}`}>
                      {q.required ? 'Skipped — required' : 'Skipped'}
                    </span>
                  )
                ) : mode !== 'live' && !passed ? (
                  <span className="qsx-hint">
                    {hintFor(q)}
                    {q.required ? ' · required' : ''}
                  </span>
                ) : answered && recordsAnswer(q) ? (
                  <span className="qsx-tag ok">{shown(value)}</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {complete ? (
        <div className={`qsx-done${missing.length ? ' warn' : ''}`} ref={doneRef}>
          <Check aria-hidden="true" />
          <div>
            {missing.length ? (
              <>
                <b>Still needed before the call can close:</b>{' '}
                {missing.map((input, i) => {
                  const at = steps.findIndex((s) => questionKey(s.question) === input.key);
                  return (
                    <span key={input.key}>
                      {i ? ', ' : ''}
                      <button type="button" className="qsx-link" onClick={() => at >= 0 && setStep(at)}>
                        {input.label}
                      </button>
                    </span>
                  );
                })}
              </>
            ) : (
              completeNote ?? (
                <>
                  <b>Script complete.</b> {answeredCount === 1 ? '1 answer' : `${answeredCount} answers`} kept for this
                  call.
                </>
              )
            )}
          </div>
        </div>
      ) : null}
      {interactive && total ? (
        <div className="qsx-nav" ref={navRef}>
          <button type="button" className="qsx-btn" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            <ArrowLeft aria-hidden="true" />
            Back
          </button>
          <span className="grow" />
          <button type="button" className="qsx-btn" onClick={advance} disabled={complete}>
            Skip step
          </button>
          <button type="button" className="qsx-btn primary" onClick={done} disabled={complete}>
            <Check aria-hidden="true" />
            Done — next
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default QuestionSteps;
