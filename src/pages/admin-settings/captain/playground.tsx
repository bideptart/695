import { useEffect, useRef, useState } from 'react';
import { Send, Bot, User, UserCheck } from 'lucide-react';
import { FormattedMessage } from '@/components/captain/FormattedMessage';
import { AssistantSwitcher, useSelectedAssistant } from './assistant-switcher';
import { SwitchAssistantDialog } from './switch-assistant-dialog';
import { usePlanBannerVisible } from '@/hooks/use-plan-banner';
import { cn } from '@/lib/utils';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import PlaygroundTemplate, { type PendingTemplate } from './widget/PlaygroundTemplate';
import PlaygroundOverview from './playground-overview';


type Source = { id: string; question: string; score?: number };
type Message = {
  role: 'user' | 'assistant';
  content: string;
  handoff?: boolean;
  sources?: Source[];
  template?: PendingTemplate;
};


const CaptainPlayground = () => {
  const planBannerVisible = usePlanBannerVisible();
  const { assistants, selectedId: assistantId, selectAssistant } = useSelectedAssistant();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Switching mid-chat clears the test conversation, so ask first; an empty
  // chat switches straight away.
  const [pendingAssistantId, setPendingAssistantId] = useState<string | null>(null);

  const switchAssistant = (id: string) => {
    selectAssistant(id);
    setMessages([]);
    setError('');
  };

  const handleSelectAssistant = (id: string) => {
    if (id === assistantId) return;
    if (messages.length === 0) {
      switchAssistant(id);
      return;
    }
    setPendingAssistantId(id);
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, isSending]);

  const handleSend = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || !assistantId || isSending) return;
    setError('');
    const nextMessages: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    setIsSending(true);
    try {
      // A template bubble has no text content — dropped from history so the
      // model isn't shown a blank assistant turn (Chatwoot: formatMessagesForApi).
      const history = messages.filter((m) => !m.template);
      const res = await captainFetch(`${CAPTAIN_API_BASE}/assistants/${assistantId}/playground`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.detail || json?.message || `Failed to get a response (${res.status})`);
      }
      const payload = json?.data || json;
      const replyContent = payload?.reply || payload?.response || 'No response';
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: replyContent, handoff: payload?.handoff, sources: payload?.sources },
        // A lead/form/button/widget action the model called this turn — shown as
        // its own bubble right after the text reply (Chatwoot: pushPendingTemplates).
        ...((payload?.pending_templates || []) as PendingTemplate[]).map((t) => ({
          role: 'assistant' as const,
          content: '',
          template: t,
        })),
      ]);
    } catch (err: any) {
      setError(err?.message || 'Failed to get a response');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className={cn(
        'flex h-full w-full flex-col gap-5 p-6',
        // The plan banner is fixed at the bottom of the viewport and overlaps
        // whatever the page puts there — on a laptop-height screen that is this
        // page's message box, which then cannot be clicked or typed into.
        planBannerVisible && 'pb-24',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-bold text-gray-950 dark:text-gray-100">Playground</div>
          <div className="text-sm text-gray-500 dark:text-gray-400">Test your assistant live before deploying it.</div>
        </div>
        <AssistantSwitcher assistants={assistants} selectedId={assistantId} onSelect={handleSelectAssistant} align="end" />
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>
      )}

      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-x-hidden overflow-y-auto rounded-2xl border border-gray-200 bg-white/70 p-5 shadow-inner dark:border-gray-700/80 dark:bg-gray-800/50"
      >
        {/* Before the first message: who the assistant is, what it knows and
            questions to try (playground-overview.tsx), instead of a blank box. */}
        {messages.length === 0 && (
          <PlaygroundOverview
            assistant={assistants.find((a) => a.id === assistantId)}
            assistantId={assistantId}
            onAsk={(text) => handleSend(text)}
          />
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex items-end gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && (
              <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary">
                <Bot className="size-4" />
              </div>
            )}
            <div className={`flex min-w-0 max-w-[70%] flex-col gap-1.5 ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              {m.template ? (
                <PlaygroundTemplate template={m.template} onPostback={(msg) => handleSend(msg)} />
              ) : (
                <div
                  className={`min-w-0 max-w-full rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                    m.role === 'user'
                      ? 'rounded-br-sm bg-blue-600 text-white'
                      : 'rounded-bl-sm border border-gray-100 bg-white text-gray-800 dark:border-gray-700 dark:bg-gray-700/90 dark:text-gray-100'
                  }`}
                >
                  <FormattedMessage content={m.content} isUser={m.role === 'user'} />
                </div>
              )}
              {m.handoff && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 dark:border dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <UserCheck className="size-3" />
                  Handed off to a human agent
                </span>
              )}

            </div>
            {m.role === 'user' && (
              <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-300">
                <User className="size-4" />
              </div>
            )}
          </div>
        ))}
        {isSending && (
          <div className="flex items-end gap-2">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary dark:bg-primary/20">
              <Bot className="size-4" />
            </div>
            <div className="rounded-2xl rounded-bl-sm border border-gray-100 bg-white px-3.5 py-2.5 text-sm text-gray-400 shadow-sm dark:border-gray-700 dark:bg-gray-700/90 dark:text-gray-400">
              Typing...
            </div>
          </div>
        )}
      </div>

      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
              if (textareaRef.current) {
                textareaRef.current.style.height = 'auto';
              }
            }
          }}
          placeholder="Type a message..."
          className="flex-1 min-h-[42px] max-h-32 resize-none rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-700 shadow-sm outline-none transition-all placeholder:text-gray-400 focus:border-primary focus:ring-4 focus:ring-primary/10 dark:border-neutral-700 dark:bg-neutral-800 dark:text-gray-100 dark:placeholder:text-gray-500 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
        />
        <button
          type="button"
          onClick={() => {
            handleSend();
            if (textareaRef.current) {
              textareaRef.current.style.height = 'auto';
            }
          }}
          disabled={!input.trim() || isSending || !assistantId}
          className="btn primary cursor-pointer active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
        >
          <Send className="size-4 stroke-[2.5]" />
          <span>Send</span>
        </button>
      </div>
      <SwitchAssistantDialog
        open={!!pendingAssistantId}
        fromName={assistants.find((a) => a.id === assistantId)?.name}
        toName={assistants.find((a) => a.id === pendingAssistantId)?.name}
        onCancel={() => setPendingAssistantId(null)}
        onConfirm={() => {
          if (pendingAssistantId) switchAssistant(pendingAssistantId);
          setPendingAssistantId(null);
        }}
      />
    </div>
  );
};

export default CaptainPlayground;
