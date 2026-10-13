import { useEffect, useState } from 'react';
import { ArrowRight, FileText, ListChecks } from 'lucide-react';
import { getCallScript } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import {
  blankQuestionScript,
  exampleQuestionScript,
  isQuestionScriptRow,
  surveyQuestionScript,
  toStoredScript,
} from '@/lib/question-script';
import { STARTING_TEMPLATES, type StartingTemplate } from './starting-templates';
import { dailMethodsArr } from './constants';
import { Modal, Tag } from '../shared/cx';
import './call-scripts.css';
import './question-builder.css';

interface StartFromProps {
  open: boolean;
  onClose: () => void;
  /* Called with the script the new one should begin from: name, type,
     description and content. The form opens with these filled in. */
  onPick: (start: {
    name: string;
    dialMethod: string;
    description: string;
    script: any[];
    pages?: any[];
  }) => void;
}

/* The two kinds of script, chosen first. */
const KINDS: Array<{ kind: 'questions' | 'pages'; title: string; text: string; icon: typeof FileText }> = [
  {
    kind: 'questions',
    title: 'Questions (step by step)',
    text: 'The agent is walked through one step at a time and taps or types each answer. Best when you need answers recorded.',
    icon: ListChecks,
  },
  {
    kind: 'pages',
    title: 'Pages of text',
    text: 'Pages of words to read, with details and questions dropped into the text. Best for a pitch read word for word.',
    icon: FileText,
  },
];

/* Built-in starting points for a question script. */
const QUESTION_STARTS = [
  {
    key: 'q-blank',
    name: 'Blank',
    dialMethod: 'PREVIEW',
    description: 'Start empty — the builder shows you how, step by step.',
    make: blankQuestionScript,
  },
  {
    key: 'q-renewal',
    name: 'Renewal — standard',
    dialMethod: 'PROGRESSIVE',
    description: 'Open, offer and close, with a choice that suggests the outcome and a detail to check.',
    make: exampleQuestionScript,
  },
  {
    key: 'q-survey',
    name: 'Customer survey',
    dialMethod: 'PREVIEW',
    description: 'A score from 1 to 5, a yes or no and a typed note, each saved to the record.',
    make: surveyQuestionScript,
  },
];

/* Where a new script begins: first which kind, then a starting point. The
   built-in starting points ship with the platform; below them, whatever this
   company has saved as a template of that kind. */
const StartFrom = ({ open, onClose, onPick }: StartFromProps) => {
  /* Nothing is chosen when the dialog opens: with Questions already
     selected, pressing it changed nothing on screen and read as "not
     clickable" (13 Oct 2026). Choosing a kind now reveals its starting
     points, and each of those opens the builder. */
  const [kind, setKind] = useState<'questions' | 'pages' | null>(null);
  useEffect(() => {
    if (open) setKind(null);
  }, [open]);
  const { data, isLoading } = useQuery({
    queryKey: ['getCallScript', 'templates'],
    queryFn: () => getCallScript({ page: 1, limit: 100, filters: [{ key: 'isTemplate', value: true }] }),
    enabled: open,
    refetchOnWindowFocus: false,
  });
  const saved: any[] = (data?.data?.data?.result?.rows || []).filter(
    (row: any) => isQuestionScriptRow(row) === (kind === 'questions'),
  );
  const typeLabel = (value: string) => dailMethodsArr.find((d) => d.value === value)?.label || value;

  const pickBuiltIn = (template: StartingTemplate) =>
    onPick({
      name: template.key === 'blank' ? '' : template.name,
      dialMethod: template.dialMethod,
      description: template.key === 'blank' ? '' : template.description,
      script: JSON.parse(JSON.stringify(template.script)),
      ...(template.pages ? { pages: JSON.parse(JSON.stringify(template.pages)) } : {}),
    });
  const pickSaved = (row: any) =>
    onPick({
      name: `${row?.name || 'Script'} copy`,
      dialMethod: row?.dialMethod || 'PREVIEW',
      description: row?.description || '',
      script: JSON.parse(JSON.stringify(row?.script || [])),
      ...(Array.isArray(row?.pages) && row.pages.length
        ? { pages: JSON.parse(JSON.stringify(row.pages)) }
        : {}),
    });

  const pickQuestions = (start: (typeof QUESTION_STARTS)[number]) =>
    onPick({
      name: start.key === 'q-blank' ? '' : start.name,
      dialMethod: start.key === 'q-blank' ? '' : start.dialMethod,
      description: start.key === 'q-blank' ? '' : start.description,
      script: toStoredScript(start.make()),
    });

  const card = (key: string, name: string, mode: string, text: string, onClick: () => void) => (
    <button key={key} type="button" className="cx-scr-start" onClick={onClick}>
      {kind === 'questions' ? (
        <ListChecks className="cx-i" aria-hidden="true" />
      ) : (
        <FileText className="cx-i" aria-hidden="true" />
      )}
      <span className="cx-scr-start-b">
        <span className="cx-scr-start-h">
          <b>{name}</b>
          <Tag>{mode}</Tag>
        </span>
        <span className="cx-scr-start-t">{text}</span>
      </span>
      <span className="cx-scr-start-go" aria-hidden="true">
        Open <ArrowRight />
      </span>
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={FileText}
      title="Start a new script from"
      sub="Choose the kind of script, then where it starts. Change anything you like once it opens."
      width={720}
    >
      <p className="cx-ruleh" style={{ marginTop: 0 }}>
        What kind of script?
      </p>
      <div className="cx-scr-kinds" role="radiogroup" aria-label="What kind of script">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            role="radio"
            aria-checked={kind === k.kind}
            className={`cx-scr-kind${kind === k.kind ? ' on' : ''}`}
            onClick={() => setKind(k.kind)}
          >
            <k.icon className="cx-i" aria-hidden="true" />
            <span>
              <b>{k.title}</b>
              <span>{k.text}</span>
            </span>
          </button>
        ))}
      </div>
      {kind === null ? (
        <p className="cx-scr-wait">Pick a kind above — its starting points appear here.</p>
      ) : (
        <>
          <p className="cx-ruleh">
            Then pick where it starts <span className="cx-scr-ruleh-sub">— it opens in the builder</span>
          </p>
          <div className="cx-scr-startgrid">
            {kind === 'questions'
              ? QUESTION_STARTS.map((t) =>
                  card(t.key, t.name, t.key === 'q-blank' ? 'Any' : typeLabel(t.dialMethod), t.description, () =>
                    pickQuestions(t),
                  ),
                )
              : STARTING_TEMPLATES.map((t) =>
                  card(t.key, t.name, typeLabel(t.dialMethod), t.description, () => pickBuiltIn(t)),
                )}
          </div>

          <p className="cx-ruleh">Your templates</p>
          {isLoading ? (
            <p className="cx-scr-wait">Loading…</p>
          ) : saved.length === 0 ? (
            <p className="cx-scr-wait">None yet. Tick “Save as a template” on any script and it will appear here.</p>
          ) : (
            <div className="cx-scr-startgrid">
              {saved.map((row) =>
                card(String(row._id), row.name, typeLabel(row.dialMethod), row.description || 'No description', () =>
                  pickSaved(row),
                ),
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
};

export default StartFrom;
