/* "See it as an agent": one pretend call through a script, a step at a time.
 *
 * Built entirely in the browser from the script's own pages: each page is a
 * step to read, each question on it is a step to answer, and a page's
 * choices are a step that decides which page comes next (the same rule the
 * agent's panel follows). Sample details stand in for the person. Nothing is
 * dialled and nothing is sent to the server. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Eye, RotateCcw, ShieldCheck } from 'lucide-react';
import { pagesOf, isPublished, pageLabel } from '@/lib/script-pages';
import { cleanAnswer } from '@/lib/script-inputs';
import { sampleScriptValues } from '@/lib/script-variables';
import { Btn, Modal, Tag } from '../shared/cx';
import { kindLabel, walkScript, type WalkAnswer, type WalkStep } from './script-outline';

const shown = (value: WalkAnswer | undefined): string => {
  if (value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
};

const ScriptPreviewModal = ({
  script,
  open,
  onClose,
  campaign,
}: {
  script: any;
  open: boolean;
  onClose: () => void;
  /* A campaign that uses this script, named in the note when there is one. */
  campaign?: string;
}) => {
  const pages = useMemo(() => pagesOf(script), [script]);
  const values = useMemo(() => sampleScriptValues(), []);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, WalkAnswer>>({});
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState('');
  const currentRef = useRef<HTMLDivElement | null>(null);

  const { steps, loopsTo } = useMemo(() => walkScript(pages, answers, values), [pages, answers, values]);
  const current: WalkStep | undefined = steps[step];
  const complete = step >= steps.length;
  const person = values['customer.name'] || 'a sample customer';
  const first = values['customer.firstname'] || 'the customer';

  const restart = () => {
    setStep(0);
    setAnswers({});
    setDraft('');
    setProblem('');
  };
  useEffect(() => {
    if (open) restart();
  }, [open, script?._id]);

  /* The typed box starts from whatever was answered before (after Back). */
  useEffect(() => {
    const prior = current ? answers[current.id] : undefined;
    setDraft(prior === undefined || typeof prior === 'boolean' ? '' : String(prior));
    setProblem('');
    currentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [step, current?.id]);

  const pick = (value: WalkAnswer) => {
    if (!current) return;
    setAnswers((prev) => ({ ...prev, [current.id]: value }));
    setProblem('');
  };

  const next = () => {
    if (!current) return;
    if (current.kind === 'input' && current.input) {
      const kind = current.input.kind;
      if (kind === 'number' || kind === 'text') {
        if (!draft.trim()) {
          setProblem('Put something in first — this is what the agent would type.');
          return;
        }
        const { value, error } = cleanAnswer(current.input, draft);
        if (error) {
          setProblem(error);
          return;
        }
        setAnswers((prev) => ({ ...prev, [current.id]: value as WalkAnswer }));
      } else if (answers[current.id] === undefined) {
        setProblem('Pick an answer first.');
        return;
      } else {
        const { error } = cleanAnswer(current.input, answers[current.id]);
        if (error) {
          setProblem(error);
          return;
        }
      }
    } else if (current.kind === 'choice' && answers[current.id] === undefined) {
      setProblem('Pick an answer first.');
      return;
    }
    setStep((s) => s + 1);
  };

  const skip = () => {
    if (!current) return;
    /* A skipped step keeps no answer, so a skipped choice leaves the route on
       the following page - what Next does when nothing was picked. */
    setAnswers((prev) => {
      const nextAnswers = { ...prev };
      delete nextAnswers[current.id];
      return nextAnswers;
    });
    setStep((s) => s + 1);
  };

  const saved = steps
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => s.kind === 'input' && s.input && i < step && answers[s.id] !== undefined)
    .map(({ s }) => ({ label: s.input!.label, key: s.input!.key, value: shown(answers[s.id]) }));

  const control = (s: WalkStep) => {
    if (s.kind === 'choice') {
      return (
        <div className="cx-scr-opts">
          {(s.choices || []).map((c) => (
            <button key={c} type="button" className={`cx-chip${answers[s.id] === c ? ' on' : ''}`} onClick={() => pick(c)}>
              {c}
            </button>
          ))}
          <span className="cx-scr-shn">Steers the script to its next page — not saved.</span>
        </div>
      );
    }
    if (s.kind !== 'input' || !s.input) return null;
    const input = s.input;
    let box = null;
    if (input.kind === 'checkbox') {
      box = (
        <div className="cx-scr-opts">
          <button type="button" className={`cx-chip${answers[s.id] === true ? ' on' : ''}`} onClick={() => pick(true)}>
            Ticked
          </button>
          <button type="button" className={`cx-chip${answers[s.id] === false ? ' on' : ''}`} onClick={() => pick(false)}>
            Not ticked
          </button>
        </div>
      );
    } else if (input.kind === 'dropdown') {
      box = (
        <div className="cx-scr-opts">
          {(input.options || []).map((o) => (
            <button key={o} type="button" className={`cx-chip${answers[s.id] === o ? ' on' : ''}`} onClick={() => pick(o)}>
              {o}
            </button>
          ))}
        </div>
      );
    } else {
      box = (
        <input
          className="cx-inp cx-scr-in"
          type={input.kind === 'number' ? 'number' : 'text'}
          value={draft}
          placeholder={input.kind === 'number' ? 'A number' : 'What the agent types'}
          aria-label={input.label}
          onChange={(e) => {
            setDraft(e.target.value);
            setProblem('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') next();
          }}
        />
      );
    }
    return (
      <>
        {box}
        <div className="cx-scr-tags">
          <Tag tone="acc">Saves to: {input.label}</Tag>
          {input.required ? <Tag tone="warn">Required</Tag> : null}
        </div>
      </>
    );
  };

  const foot = (
    <>
      <Btn icon={RotateCcw} onClick={restart}>
        Start again
      </Btn>
      <span className="grow" />
      <Btn tone="primary" onClick={onClose}>
        Close
      </Btn>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={Eye}
      title={`${script?.name || 'Script'} — as an agent sees it`}
      label="The agent's view"
      width={680}
      foot={foot}
    >
      <div className="cx-scr-spnote">
        <ShieldCheck aria-hidden="true" />
        <div>
          This is a preview on a pretend call with <b>{person}</b>
          {campaign ? (
            <>
              {' '}
              from <b>{campaign}</b>
            </>
          ) : null}
          . Nobody is called and nothing is saved.
        </div>
      </div>
      <div className="cx-scr-spwrap">
        <div className="cx-scr-scrh">
          <b>
            {script?.name || 'Script'} · {isPublished(script) ? 'Published' : 'Draft'}
          </b>
          <span>{complete ? 'Complete' : `Step ${step + 1} of ${steps.length}`}</span>
        </div>
        <div className="cx-scr-sprog">
          <i style={{ width: `${(Math.min(step, steps.length) / Math.max(1, steps.length)) * 100}%` }} />
        </div>
        <div className="cx-scr-steps">
          {steps.map((s, i) => {
            const on = i === step;
            const done = i < step;
            const answer = answers[s.id];
            return (
              <div
                key={`${s.id}-${i}`}
                ref={on ? currentRef : undefined}
                className={`cx-scr-stp${on ? ' on' : ''}${done ? ' done' : ''}`}
              >
                <div className="cx-scr-stn">{done ? <Check aria-hidden="true" /> : i + 1}</div>
                <div className="cx-scr-stb">
                  <small>{s.pageTitle}</small>
                  <b className={s.kind === 'say' ? 'say' : undefined}>{s.text}</b>
                  {on ? (
                    <>
                      {s.kind === 'say' ? <span className="cx-scr-shn">Read aloud — nothing to record.</span> : null}
                      {control(s)}
                      {problem ? <span className="cx-scr-problem">{problem}</span> : null}
                    </>
                  ) : done && answer !== undefined && s.kind !== 'say' ? (
                    <Tag tone="ok">{shown(answer)}</Tag>
                  ) : done && s.kind !== 'say' ? (
                    <span className="cx-scr-shn">Skipped</span>
                  ) : !done && s.kind === 'input' && s.input ? (
                    <span className="cx-scr-shn">Answer: {kindLabel(s.input)}</span>
                  ) : !done && s.kind === 'choice' ? (
                    <span className="cx-scr-shn">Choices: {(s.choices || []).join(' / ')}</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
        {!complete && steps.length ? (
          <div className="cx-scr-spbar">
            <Btn icon={ArrowLeft} disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
              Back
            </Btn>
            <span className="grow" />
            <Btn onClick={skip}>Skip step</Btn>
            <Btn icon={Check} tone="primary" onClick={next}>
              Done — next
            </Btn>
          </div>
        ) : null}
        {complete ? (
          <div className="cx-lock ok" style={{ marginTop: 12 }}>
            <Check className="cx-i" aria-hidden="true" />
            <div>
              <b>That's the whole script.</b> The agent now picks what happened and the call closes.
              {loopsTo ? ` (After this the script sends the call back to "${pageLabel(pages, loopsTo)}".)` : ''}
            </div>
          </div>
        ) : null}
        {saved.length ? (
          <div className="cx-scr-spsaved">
            <p className="cx-ruleh" style={{ marginTop: 0 }}>
              What would be saved to {first}'s record
            </p>
            {saved.map((row) => (
              <div className="cx-scr-kv2" key={row.key}>
                <span>{row.label}</span>
                <b>{row.value}</b>
              </div>
            ))}
            <p className="cx-scr-shn" style={{ margin: '6px 0 0' }}>
              On a real call these are saved with the outcome the agent picks.
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

export default ScriptPreviewModal;
