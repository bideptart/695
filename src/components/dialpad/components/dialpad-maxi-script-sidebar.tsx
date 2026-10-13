import Loader from '@/components/custom/loader';
import { resolveScriptNodes, scriptValuesFromCall, type ScriptVariableValues } from '@/lib/script-variables';
import { nextPageId, pagesOf, type ScriptPage } from '@/lib/script-pages';
import ScriptPagesViewer from '@/components/custom/script-pages-viewer';
import TextEditor from '@/components/custom/text-editor';
import { Check } from 'lucide-react';
import {
  scriptInputsIn,
  validateScriptAnswers,
  type ScriptAnswerValue,
  type ScriptAnswers,
} from '@/lib/script-inputs';
import type { ScriptRun } from '@/components/custom/script-blocks';
import { useDialpad } from '@/hooks/use-dialpad';
import { getCallScriptDetail } from '@/services/api';
import QuestionSteps from '@/components/custom/question-steps';
import { questionInputs, questionScriptOf, suggestOutcome } from '@/lib/question-script';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';

/* The call this script is being read on, so its placeholders can be filled in.
   Built by the panel above, which already holds the lead, the caller, the
   agent and the campaign or queue. */
export type ScriptCallValues = {
  customerName?: unknown;
  customerNumber?: unknown;
  customerEmail?: unknown;
  agentName?: unknown;
  agentExtension?: unknown;
  agentEmail?: unknown;
  companyName?: unknown;
  campaignName?: unknown;
  queueName?: unknown;
};

type DialpadMaxiScriptSidebarProps = {
  scriptId: string;
  call?: ScriptCallValues;
  sessionId?: string | null;
  /* The disposition the agent has chosen so far on this call: a page can
     send the call to another page on the strength of it. */
  disposition?: string | null;
  /* The full-page campaign call screen: the same pages drawn as the
     prototype's numbered steps. */
  fullPage?: boolean;
  /* No call yet: the steps are listed to read ahead, none is open.
     'waiting' - nobody on screen; 'preview' - a lead is on screen. */
  readAhead?: 'waiting' | 'incoming' | 'preview' | null;
};

/* The words of a page, flattened, for the one-line summary of a step that
   is not the open one. */
const plainText = (nodes: unknown): string => {
  const out: string[] = [];
  const walk = (node: any) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (typeof node.text === 'string') out.push(node.text);
    if (Array.isArray(node.children)) {
      node.children.forEach(walk);
      if (node.type && node.type !== 'text') out.push(' ');
    }
  };
  walk(nodes);
  return out.join('').replace(/\s+/g, ' ').trim();
};

/* The script as the prototype's steps: a progress bar, every step on the
   path numbered, the open one with its words, its questions and its choices,
   and Back / Skip step under them. The path and every rule are the page
   reader's (ScriptPagesViewer): Next follows a choice made here, then the
   call's disposition, then the following page - so a step for the other
   branch is never listed. Answers go through the same scriptRun. */
const ScriptSteps = ({
  title,
  pages,
  values,
  disposition,
  resetKey,
  scriptRun,
  readAhead,
}: {
  title: string;
  pages: ScriptPage[];
  values: ScriptVariableValues;
  disposition?: string | null;
  resetKey: string;
  scriptRun: ScriptRun | null;
  readAhead: 'waiting' | 'incoming' | 'preview' | null;
}) => {
  const [trail, setTrail] = useState<string[]>([]);
  const [choice, setChoice] = useState<string | null>(null);
  useEffect(() => {
    setTrail(pages[0] ? [pages[0].id] : []);
    setChoice(null);
  }, [resetKey, pages]);

  const currentId = trail[trail.length - 1] || pages[0]?.id || '';
  /* The steps still ahead on this path, as Next would walk them now. */
  const steps = useMemo(() => {
    const path = trail.length ? [...trail] : currentId ? [currentId] : [];
    const seen = new Set(path);
    let id: string | null = currentId;
    for (let guard = 0; guard < 40 && id; guard += 1) {
      const next = nextPageId(pages, id, { choice: null, disposition });
      if (!next || seen.has(next)) break;
      path.push(next);
      seen.add(next);
      id = next;
    }
    return path;
  }, [trail, currentId, pages, disposition]);
  const at = Math.max(0, (trail.length || 1) - 1);
  const current = pages.find((page) => page.id === currentId) || pages[0];
  const targetId = current ? nextPageId(pages, current.id, { choice, disposition }) : null;
  const [finished, setFinished] = useState(false);
  useEffect(() => setFinished(false), [resetKey]);

  const goTo = (id: string | null) => {
    if (!id) return;
    setTrail((prev) => [...prev, id]);
    setChoice(null);
  };
  const goBack = () => {
    if (finished) {
      setFinished(false);
      return;
    }
    setTrail((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
    setChoice(null);
  };
  const advance = () => {
    if (targetId) goTo(targetId);
    else setFinished(true);
  };
  const pick = (label: string) => {
    setChoice(label);
    const id = current ? nextPageId(pages, current.id, { choice: label, disposition }) : null;
    if (id) goTo(id);
  };

  if (!current) return null;
  const live = !readAhead;
  const total = steps.length;
  const done = finished ? total : at;
  return (
    <div className="cx-dial-scr">
      <div className="cx-dial-scrh">
        <b>{title}</b>
        <span>{finished ? 'Complete' : `Step ${at + 1} of ${total}`}</span>
      </div>
      <div className="cx-dial-sprog" aria-hidden="true">
        <i style={{ width: `${total ? Math.min(100, (done / total) * 100) : 0}%` }} />
      </div>
      {readAhead ? (
        <p className="cx-dial-scrnote">
          {readAhead === 'waiting'
            ? 'Opens step by step when someone answers. Here’s what you’ll cover:'
            : readAhead === 'incoming'
              ? 'Opens step by step when someone calls. Here’s what you’ll cover:'
              : 'Read ahead now — answers can be picked once the call connects.'}
        </p>
      ) : null}
      <div className="cx-dial-steps">
        {steps.map((id, index) => {
          const page = pages.find((item) => item.id === id);
          if (!page) return null;
          const isOn = live && !finished && index === at;
          const isDone = live && (finished ? index <= at : index < at);
          const words = plainText(resolveScriptNodes(page.body, values));
          return (
            <div
              key={`${id}-${index}`}
              className={`cx-dial-stp${isOn ? ' on' : ''}${isDone ? ' done' : ''}`}
            >
              <div className="cx-dial-stn">{isDone ? <Check aria-hidden="true" /> : index + 1}</div>
              <div className="cx-dial-stb">
                <small>{page.title || `Step ${index + 1}`}</small>
                {isOn ? (
                  <>
                    <div className="cx-dial-stbody">
                      <TextEditor
                        key={`${resetKey}-${page.id}-${trail.length}`}
                        initialValue={resolveScriptNodes(page.body, values)}
                        readOnly={true}
                        maxHeight="h-auto text-[13.5px]"
                        scriptRun={scriptRun}
                      />
                    </div>
                    {page.choices.length ? (
                      <div className="cx-dial-opts">
                        {page.choices.map((label) => (
                          <button
                            key={label}
                            type="button"
                            className={`cx-dial-chip2${choice === label ? ' on' : ''}`}
                            onClick={() => pick(label)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button type="button" className="cx-dial-chip2 on" onClick={advance}>
                        Done — next
                      </button>
                    )}
                  </>
                ) : (
                  <b>{words || 'No words on this step'}</b>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {finished ? (
        <p className="cx-dial-scrdone">
          <Check aria-hidden="true" />
          <span>
            <b>Script complete.</b> Your answers are saved with the outcome.
          </span>
        </p>
      ) : null}
      {live ? (
        <div className="cx-dial-stnav">
          <button type="button" className="cx-dial-btn" onClick={goBack} disabled={!finished && trail.length <= 1}>
            Back
          </button>
          <button type="button" className="cx-dial-btn primary" onClick={advance} disabled={finished}>
            {targetId ? 'Skip step' : 'Finish'}
          </button>
        </div>
      ) : null}
    </div>
  );
};

type ScriptNode = {
  type?: string;
  children?: Array<{ text?: string }>;
};

type CallScriptDetail = {
  _id?: string;
  name?: string;
  script?: ScriptNode[] | string | null;
  content?: ScriptNode[] | string | null;
  pages?: unknown;
};

const EMPTY_SCRIPT_BLOCKS = [
  {
    type: 'paragraph',
    children: [{ text: '' }],
  },
];

const resolveScriptDetailPayload = (response: any): CallScriptDetail | null => {
  if (!response) return null;
  return (
    response?.data?.data?.result ||
    response?.data?.result ||
    response?.data?.data ||
    response?.result ||
    null
  );
};

const resolveScriptBlocks = (scriptDetail: CallScriptDetail | null): ScriptNode[] => {
  const rawScript = scriptDetail?.script ?? scriptDetail?.content;

  if (Array.isArray(rawScript)) return rawScript;

  if (typeof rawScript === 'string') {
    const normalizedScript = rawScript.trim();
    if (!normalizedScript) return EMPTY_SCRIPT_BLOCKS;

    try {
      const parsed = JSON.parse(normalizedScript);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return [
        {
          type: 'paragraph',
          children: [{ text: normalizedScript }],
        },
      ];
    }

    return [
      {
        type: 'paragraph',
        children: [{ text: normalizedScript }],
      },
    ];
  }

  if (rawScript && typeof rawScript === 'object') {
    if (Array.isArray((rawScript as any).children)) return [rawScript];
    return EMPTY_SCRIPT_BLOCKS;
  }

  return EMPTY_SCRIPT_BLOCKS;
};

const DialpadMaxiScriptSidebar = ({
  scriptId,
  sessionId,
  call,
  disposition,
  fullPage = false,
  readAhead = null,
}: DialpadMaxiScriptSidebarProps) => {
  const normalizedScriptId = String(scriptId || '').trim();

  const {
    data: scriptDetail,
    isLoading: isScriptLoading,
    isError: isScriptError,
    error: scriptError,
  } = useQuery({
    queryKey: ['getCallScriptDetail', 'dialpad-maxi-script-sidebar', normalizedScriptId],
    queryFn: () => getCallScriptDetail({ scriptId: normalizedScriptId }),
    select: (response: any) => resolveScriptDetailPayload(response),
    enabled: Boolean(normalizedScriptId),
  });

  const scriptTitle = String(scriptDetail?.name || '').trim() || 'Call Script';
  const callValues = useMemo(() => scriptValuesFromCall(call || {}), [call]);
  /* The script is stored with its placeholders and resolved every time it is
     read, so the same script says the right name on every call. A script
     saved before pages existed is one page; the viewer reads either. */
  const pages = useMemo(
    () => pagesOf({ pages: scriptDetail?.pages, script: resolveScriptBlocks(scriptDetail ?? null) }),
    [scriptDetail],
  );
  /* A question script (sections of questions, src/lib/question-script.ts)
     is walked by QuestionSteps; every other script by the page reader. */
  const questionScript = useMemo(() => questionScriptOf(scriptDetail), [scriptDetail]);
  /* Every block on every page, for the questions the script asks. */
  const scriptBlocks = useMemo(() => pages.flatMap((page) => page.body as any[]), [pages]);
  const hasScriptContent = useMemo(
    () =>
      pages.some((page) =>
        page.body.some((block: any) =>
          Array.isArray(block?.children)
            ? block.children.some((child: any) => String(child?.text || '').trim().length > 0) ||
              block.type === 'input' ||
              block.type === 'embed'
            : false,
        ),
      ),
    [pages],
  );
  /* The server says why in words when it refuses - a draft, most likely. */
  const scriptErrorText =
    (scriptError as any)?.response?.data?.error?.message ||
    (scriptError as any)?.response?.data?.message ||
    'Unable to load script.';

  /* The questions this script asks, and what the agent has answered so far.
     Answers live on the session so the disposition save (a different tab)
     can send them with the call; with no session yet - a preview lead - they
     are kept here until one exists. */
  const { sessions, patchSession } = useDialpad();
  const session = sessionId ? sessions?.[sessionId] : null;
  const scriptInputs = useMemo(
    () => (questionScript ? questionInputs(questionScript) : scriptInputsIn(scriptBlocks)),
    [questionScript, scriptBlocks],
  );
  const [localAnswers, setLocalAnswers] = useState<ScriptAnswers>({});
  const answers: ScriptAnswers = session?.scriptAnswers ?? localAnswers;
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!sessionId || !session) return;
    if (session.scriptInputs === scriptInputs && (session.scriptId || '') === normalizedScriptId) return;
    /* The questions for the save's validation, and the script's id so the
       saved disposition says which script the answers belong to. */
    patchSession(sessionId, { scriptInputs, scriptId: normalizedScriptId });
  }, [sessionId, session, scriptInputs, normalizedScriptId, patchSession]);

  const onAnswer = useCallback(
    (key: string, value: ScriptAnswerValue) => {
      setTouched(true);
      const next = { ...answers, [key]: value };
      if (sessionId && session) patchSession(sessionId, { scriptAnswers: next });
      else setLocalAnswers(next);
    },
    [answers, sessionId, session, patchSession],
  );

  /* A question script's answers: the same store, and `undefined` takes an
     answer back. */
  const onQuestionAnswer = useCallback(
    (key: string, value: ScriptAnswerValue | undefined) => {
      const next: ScriptAnswers = { ...answers };
      if (value === undefined) delete next[key];
      else next[key] = value;
      if (sessionId && session) patchSession(sessionId, { scriptAnswers: next });
      else setLocalAnswers(next);
    },
    [answers, sessionId, session, patchSession],
  );
  /* The outcome the answers point to, for the wrap-up's "this looks like". */
  const suggestedOutcome = questionScript ? suggestOutcome(questionScript, answers)?.outcome || '' : '';
  useEffect(() => {
    if (!sessionId || !session) return;
    if ((session.scriptSuggestedOutcome || '') === suggestedOutcome) return;
    patchSession(sessionId, { scriptSuggestedOutcome: suggestedOutcome || null });
  }, [sessionId, session, suggestedOutcome, patchSession]);
  const questionStepsFor = (compact: boolean) =>
    questionScript ? (
      questionScript.status === 'draft' ? (
        <p className={compact ? 'mt-2 text-[13px] text-[#6c809e] sm:text-sm' : 'cx-dial-empty'}>
          This script is still a draft. Ask a supervisor to publish it on the Call scripts page.
        </p>
      ) : (
        <QuestionSteps
          className={compact ? 'qsx-compact' : 'cx-dial-qs'}
          title={scriptTitle}
          qs={questionScript}
          values={callValues}
          answers={answers}
          onAnswer={onQuestionAnswer}
          mode={readAhead ? 'readahead' : 'live'}
          readAheadNote={
            readAhead === 'waiting'
              ? 'Opens step by step when someone answers. Here’s what you’ll cover:'
              : readAhead === 'incoming'
                ? 'Opens step by step when someone calls. Here’s what you’ll cover:'
                : 'Read ahead now — answers can be picked once the call connects.'
          }
          resetKey={`${sessionId || 'session'}-${normalizedScriptId}`}
          completeNote={
            <>
              <b>Script complete.</b> The answers are saved with the outcome you pick.
            </>
          }
        />
      )
    ) : null;

  /* Problems are shown only once the agent has started answering, so a
     fresh script is not covered in red before they have read it. */
  const problems = useMemo(() => {
    if (!touched) return {};
    return Object.fromEntries(
      validateScriptAnswers(scriptInputs, answers).problems.map((p) => [p.key, p.message]),
    );
  }, [touched, scriptInputs, answers]);

  const scriptRun: ScriptRun = useMemo(
    () => ({ answers, onAnswer, values: callValues, problems }),
    [answers, onAnswer, callValues, problems],
  );

  if (fullPage) {
    return (
      <section className="cx-dial-scrwrap" aria-label="Script">
        {!normalizedScriptId ? (
          <p className="cx-dial-empty">No script assigned.</p>
        ) : isScriptLoading ? (
          <div className="cx-dial-empty">
            <Loader variant="blue" />
          </div>
        ) : isScriptError ? (
          <p className="cx-dial-empty">{scriptErrorText}</p>
        ) : questionScript ? (
          questionStepsFor(false)
        ) : hasScriptContent ? (
          <ScriptSteps
            title={scriptTitle}
            pages={pages}
            values={callValues}
            disposition={disposition}
            resetKey={`${sessionId || 'session'}-${normalizedScriptId}`}
            scriptRun={readAhead ? null : scriptRun}
            readAhead={readAhead}
          />
        ) : (
          <p className="cx-dial-empty">Script content not available.</p>
        )}
      </section>
    );
  }

  return (
    <aside className="h-full min-h-0 rounded-2xl border border-ucass-active-bg bg-white p-2.5">
      <div className="flex h-full min-h-0 flex-col">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5a7396] sm:text-xs">
          Script
        </p>
        <p className="mt-1 truncate text-xs font-semibold text-[#2b4568]">{scriptTitle}</p>

        {!normalizedScriptId ? (
          <p className="mt-2 text-[13px] text-[#6c809e] sm:text-sm">No script assigned.</p>
        ) : isScriptLoading ? (
          <div className="mt-3 flex min-h-0 flex-1 items-center justify-center">
            <Loader variant="blue" />
          </div>
        ) : isScriptError ? (
          <p className="mt-2 text-[13px] text-[#6c809e] sm:text-sm">{scriptErrorText}</p>
        ) : questionScript ? (
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto">{questionStepsFor(true)}</div>
        ) : hasScriptContent ? (
          <div className="mt-2 min-h-0 flex-1">
            <ScriptPagesViewer
              pages={pages}
              values={callValues}
              disposition={disposition}
              resetKey={`${sessionId || 'session'}-${normalizedScriptId}`}
              scriptRun={scriptRun}
              dense
            />
          </div>
        ) : (
          <p className="mt-2 text-[13px] text-[#6c809e] sm:text-sm">
            Script content not available.
          </p>
        )}
      </div>
    </aside>
  );
};

export default DialpadMaxiScriptSidebar;
