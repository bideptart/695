/* Question scripts on the Call scripts page: the read-only outline (the
 * prototype's `.qrow` list), the agent's-eye preview used by the builder and
 * by "See it as an agent", and that dialog. All three read the same
 * QuestionScript; nothing here talks to the server. */
import { useMemo, useState } from 'react';
import { Eye, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';
import QuestionSteps from '@/components/custom/question-steps';
import {
  detailLabel,
  optionLabels,
  questionInputs,
  stepsOf,
  suggestOutcome,
  tokensToWords,
  answerTypeLabel,
  type Question,
  type QuestionScript,
} from '@/lib/question-script';
import { answersToRows, type ScriptAnswerValue, type ScriptAnswers } from '@/lib/script-inputs';
import { sampleScriptValues } from '@/lib/script-variables';
import { Btn, Modal, Tag } from '../shared/cx';
import './question-builder.css';

const answerLine = (q: Question): string => {
  if (q.answer === 'say') return 'Read aloud';
  if (q.answer === 'yesno' || q.answer === 'choice') return `Answer: ${optionLabels(q).join(' / ')}`;
  if (q.answer === 'field') return `Checks the ${detailLabel(q).toLowerCase()} on the record`;
  return `Answer: ${answerTypeLabel(q.answer)}`;
};

/* The read view: every part and step, with what it records and suggests. */
export const QuestionOutline = ({ qs }: { qs: QuestionScript }) => {
  if (!stepsOf(qs).length) {
    return <p className="cx-scr-none">This script has no questions yet. Press “Edit this script” to add some.</p>;
  }
  return (
    <div className="cx-scr-outline">
      {qs.sections.map((section, si) => (
        <section key={section.id}>
          <p className="cx-ruleh cx-scr-sec">{section.title || `Part ${si + 1}`}</p>
          {section.questions.length ? null : <p className="cx-scr-none">Nothing in this part yet.</p>}
          {section.questions.map((q) => {
            const outcomes = (q.options || []).filter((o) => o.outcome);
            return (
              <div className="cx-scr-qrow" key={q.id}>
                <div>
                  <b className={q.answer === 'say' ? 'cx-scr-say' : undefined}>
                    {tokensToWords(q.text) || '(no words yet)'}
                  </b>
                  <span>{answerLine(q)}</span>
                  {q.help ? <span className="qb-ol-help">Note for the agent: {q.help}</span> : null}
                </div>
                {q.required || q.saveAs || outcomes.length ? (
                  <div className="cx-scr-qtags">
                    {q.required ? <Tag tone="warn">Required</Tag> : null}
                    {q.saveAs ? <Tag tone="acc">Saves to: {q.saveAs}</Tag> : null}
                    {outcomes.map((o) => (
                      <Tag key={o.label} tone="ai" title="Offered at wrap-up when this answer is given">
                        {o.label} → {o.outcome}
                      </Tag>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
};

/* The agent's view on a pretend call, with what would be saved and the
   outcome the answers would suggest. `title` is the script's name. */
export const QuestionPreview = ({
  qs,
  title,
  campaign,
  showNote = true,
}: {
  qs: QuestionScript;
  title: string;
  campaign?: string;
  showNote?: boolean;
}) => {
  const values = useMemo(() => sampleScriptValues(), []);
  const [answers, setAnswers] = useState<ScriptAnswers>({});
  const [run, setRun] = useState(0);
  const inputs = useMemo(() => questionInputs(qs), [qs]);
  const saved = answersToRows(answers, inputs);
  const suggestion = suggestOutcome(qs, answers);
  const onAnswer = (key: string, value: ScriptAnswerValue | undefined) =>
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
  const first = values['customer.firstname'] || 'the customer';
  return (
    <div className="qb-pv">
      {showNote ? (
        <div className="cx-scr-spnote">
          <ShieldCheck aria-hidden="true" />
          <div>
            A pretend call with <b>{values['customer.name'] || 'a sample customer'}</b>
            {campaign ? (
              <>
                {' '}
                from <b>{campaign}</b>
              </>
            ) : null}
            . Nobody is called and nothing is saved.
          </div>
        </div>
      ) : null}
      <QuestionSteps
        title={title || 'Untitled script'}
        qs={qs}
        values={values}
        answers={answers}
        onAnswer={onAnswer}
        mode="preview"
        resetKey={`preview-${run}`}
        completeNote={
          <>
            <b>That’s the whole script.</b> The agent now picks what happened and the answers are saved with the call.
          </>
        }
      />
      {suggestion ? (
        <div className="qb-pv-suggest">
          <Sparkles aria-hidden="true" />
          <span>
            At wrap-up the agent would see: “From the script answers, this looks like <b>{suggestion.outcome}</b>.”
          </span>
        </div>
      ) : null}
      {saved.length ? (
        <div className="cx-scr-spsaved">
          <p className="cx-ruleh" style={{ marginTop: 0 }}>
            What would be saved to {first}’s record
          </p>
          {saved.map((row) => (
            <div className="cx-scr-kv2" key={row.key}>
              <span>{row.label}</span>
              <b>{row.text}</b>
            </div>
          ))}
        </div>
      ) : null}
      {Object.keys(answers).length ? (
        <div className="qb-pv-again">
          <Btn
            small
            icon={RotateCcw}
            onClick={() => {
              setAnswers({});
              setRun((n) => n + 1);
            }}
          >
            Start again
          </Btn>
        </div>
      ) : null}
    </div>
  );
};

export const QuestionPreviewModal = ({
  qs,
  name,
  statusText,
  open,
  onClose,
  campaign,
}: {
  qs: QuestionScript;
  name: string;
  statusText: string;
  open: boolean;
  onClose: () => void;
  campaign?: string;
}) => (
  <Modal
    open={open}
    onClose={onClose}
    icon={Eye}
    title={`${name || 'Script'} — as an agent sees it`}
    label="The agent's view"
    width={680}
    foot={
      <>
        <span className="grow" />
        <Btn tone="primary" onClick={onClose}>
          Close
        </Btn>
      </>
    }
  >
    {open ? <QuestionPreview qs={qs} title={`${name || 'Script'} · ${statusText}`} campaign={campaign} /> : null}
  </Modal>
);
