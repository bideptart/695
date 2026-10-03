import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, FileText, MessageCircleQuestion, Sparkles, Workflow } from 'lucide-react';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';

/**
 * What the Playground shows before the first message. It used to be a grey
 * robot and one line, even for an assistant with documents, FAQs and
 * scenarios behind it - nothing said what had been set up or what to try.
 *
 * Now: the assistant (name, description), how it greets people (its welcome
 * message as a preview bubble), what it knows (documents, FAQs, scenarios,
 * each linking to its page), and its own FAQ questions as one-click starters.
 * It reads the same lists the Documents, FAQs and Scenarios pages read; it
 * changes nothing.
 */

type Props = {
  assistant: any | undefined;
  assistantId: string;
  onAsk: (text: string) => void;
};

type Knowledge = {
  documents: number | null;
  faqs: number | null;
  scenarios: number | null;
  questions: string[];
};

const EMPTY: Knowledge = { documents: null, faqs: null, scenarios: null, questions: [] };

/* Descriptions are written in a rich-text field; show them as plain text. */
const plainText = (value: unknown) =>
  String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const readJson = async (url: string) => {
  const res = await captainFetch(url);
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error('unavailable');
  return json;
};

const FALLBACK_STARTERS = [
  'What can you help me with?',
  'How do I get started?',
  'Can I talk to a person?',
];

const PlaygroundOverview = ({ assistant, assistantId, onAsk }: Props) => {
  const [knowledge, setKnowledge] = useState<Knowledge>(EMPTY);

  useEffect(() => {
    if (!assistantId) return;
    let alive = true;
    setKnowledge(EMPTY);
    const params = new URLSearchParams({ assistant_id: assistantId, page: '1' });
    Promise.allSettled([
      readJson(`${CAPTAIN_API_BASE}/documents?${params.toString()}`),
      readJson(`${CAPTAIN_API_BASE}/faqs?${params.toString()}`),
      readJson(`${CAPTAIN_API_BASE}/assistants/${assistantId}/scenarios`),
    ]).then(([docs, faqs, scenarios]) => {
      if (!alive) return;
      const docJson = docs.status === 'fulfilled' ? docs.value : null;
      const faqJson = faqs.status === 'fulfilled' ? faqs.value : null;
      const scenarioJson = scenarios.status === 'fulfilled' ? scenarios.value : null;
      setKnowledge({
        documents: docJson ? (docJson.meta?.total_count ?? (docJson.data || []).length) : null,
        faqs: faqJson ? (faqJson.meta?.total_count ?? (faqJson.data || []).length) : null,
        scenarios: scenarioJson ? (scenarioJson.data || []).length : null,
        questions: ((faqJson?.data || []) as any[])
          .map((faq) => String(faq?.question || '').trim())
          .filter(Boolean)
          .slice(0, 4),
      });
    });
    return () => {
      alive = false;
    };
  }, [assistantId]);

  if (!assistantId) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400">
        <Bot className="size-8 text-gray-300 dark:text-gray-600" />
        Create an assistant under Assistants to test it here.
      </div>
    );
  }

  const name = assistant?.name || 'This assistant';
  const description = plainText(assistant?.description);
  const welcome = plainText(assistant?.config?.welcome_message);
  const starters = knowledge.questions.length ? knowledge.questions : FALLBACK_STARTERS;
  const tiles = [
    {
      key: 'documents',
      label: 'Documents',
      value: knowledge.documents,
      icon: FileText,
      to: '/admin-settings/captain/documents',
    },
    {
      key: 'faqs',
      label: 'FAQs',
      value: knowledge.faqs,
      icon: MessageCircleQuestion,
      to: '/admin-settings/captain/faqs',
    },
    {
      key: 'scenarios',
      label: 'Scenarios',
      value: knowledge.scenarios,
      icon: Workflow,
      to: '/admin-settings/captain/scenarios',
    },
  ];

  return (
    <div className="mx-auto flex h-full w-full max-w-2xl flex-col justify-center gap-5 py-2">
      <div className="flex items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/20">
          <Bot className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold text-gray-950 dark:text-gray-100">{name}</div>
          <p className="mt-0.5 line-clamp-2 text-sm text-gray-500 dark:text-gray-400">
            {description || 'Ask it something to see how it answers before you put it live.'}
          </p>
        </div>
      </div>

      {welcome ? (
        <div className="flex items-end gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary dark:bg-primary/20">
            <Bot className="size-4" />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              How it greets people
            </span>
            <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-2.5 text-sm text-gray-800 shadow-sm dark:border-gray-700 dark:bg-gray-700/90 dark:text-gray-100">
              {welcome}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-3 gap-2.5">
        {tiles.map(({ key, label, value, icon: Glyph, to }) => (
          <Link
            key={key}
            to={to}
            className="group flex flex-col gap-1 rounded-xl border border-gray-200 bg-white px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary/5 dark:border-gray-700 dark:bg-gray-800/60"
          >
            <span className="flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-gray-400">
              {label}
              <Glyph className="size-4 text-gray-400 group-hover:text-primary" />
            </span>
            <span className="text-xl font-bold tabular-nums text-gray-900 dark:text-gray-100">
              {value === null ? '—' : value}
            </span>
          </Link>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">
          <Sparkles className="size-3.5 text-primary" />
          {knowledge.questions.length ? 'Try one of its FAQs' : 'Try asking'}
        </span>
        <div className="flex flex-wrap gap-2">
          {starters.map((question) => (
            <button
              key={question}
              type="button"
              onClick={() => onAsk(question)}
              className="max-w-full cursor-pointer truncate rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-left text-sm text-gray-700 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              {question}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default PlaygroundOverview;
