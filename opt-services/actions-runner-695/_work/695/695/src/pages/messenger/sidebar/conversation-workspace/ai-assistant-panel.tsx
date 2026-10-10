import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Minus, Send, Sparkles } from 'lucide-react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import Loader from '@/components/custom/loader';
import { cn } from '@/lib/utils';
import { askAiAssistant } from '@/lib/ai-service';
import { useSelectedAssistant } from '@/pages/admin-settings/captain/assistant-switcher';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

interface AiAssistantChatMessage {
  id: string;
  me: boolean;
  text: string;
  timestamp: string;
}

interface AiAssistantPanelProps {
  onClose: () => void;
  conversation?: any;
}

const QUICK_ACTIONS = ['Campaign Analysis', 'Lead Insights', 'Performance Tips'];

const aiMarkdownPlugins = [remarkGfm, remarkBreaks];

const aiMarkdownClassName = [
  'text-sm leading-6 break-words overflow-x-auto',
  '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
  '[&_p]:mb-2',
  '[&_h1]:mb-2 [&_h1]:text-base [&_h1]:font-semibold',
  '[&_h2]:mb-2 [&_h2]:text-[15px] [&_h2]:font-semibold',
  '[&_h3]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold',
  '[&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5',
  '[&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5',
  '[&_li]:mb-1 [&_li>p]:mb-1',
  '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-gray-300 dark:[&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-gray-700 dark:[&_blockquote]:text-muted-foreground',
  '[&_pre]:my-2 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-gray-50 dark:[&_pre]:bg-muted [&_pre]:p-2',
  '[&_code]:rounded [&_code]:bg-gray-100 dark:[&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[12px]',
  '[&_pre_code]:bg-transparent [&_pre_code]:p-0',
  '[&_table]:my-2 [&_table]:border-collapse [&_table]:text-xs',
  '[&_th]:border [&_th]:border-gray-300 dark:[&_th]:border-border [&_th]:bg-gray-50 dark:[&_th]:bg-muted [&_th]:px-2 [&_th]:py-1 [&_th]:text-left',
  '[&_td]:border [&_td]:border-gray-200 dark:[&_td]:border-border [&_td]:px-2 [&_td]:py-1',
].join(' ');

const aiMarkdownComponents: Components = {
  a: ({ node, ...props }) => {
    void node;
    return (
      <a
        {...props}
        className="text-primary underline underline-offset-2"
        target="_blank"
        rel="noreferrer"
      />
    );
  },
};

const formatMessageTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

const AiAssistantPanel = ({ onClose, conversation }: AiAssistantPanelProps) => {
  const [text, setText] = useState('');
  const [chat, setChat] = useState<AiAssistantChatMessage[]>([]);
  const [isReplying, setIsReplying] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Same shared "which Captain assistant" state Documents/FAQs/Playground
  // already use (admin-settings/captain/assistant-switcher.tsx) -- picking
  // one here persists across those pages too, and vice versa, since it's
  // one localStorage-backed selection rather than a panel-local one.
  const { assistants, selectedId, selectAssistant } = useSelectedAssistant();
  const selectedAssistant = assistants.find((a) => a.id === selectedId);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [chat.length, isReplying]);

  const copyText = (id: string, content: string) => {
    navigator.clipboard?.writeText(content);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const send = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed || isReplying) return;

    const userMessage: AiAssistantChatMessage = {
      id: `me-${Date.now()}`,
      me: true,
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    setChat((prev) => [...prev, userMessage]);
    setText('');
    setIsReplying(true);

    try {
      const reply = await askAiAssistant({
        question: trimmed,
        conversation,
        assistantId: selectedId || undefined,
      });

      setChat((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          me: false,
          text: reply || "I couldn't find an answer for that right now. Please try again.",
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      console.warn('AI Assistant error:', err);
      setChat((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          me: false,
          text: "I couldn't reach the AI service right now. Please try again in a moment.",
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsReplying(false);
    }
  };

  return (
    <aside className="hidden h-full min-h-0 w-80 shrink-0 flex-col border-l border-gray-200 bg-white lg:flex dark:border-gray-800 dark:bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 bg-primary px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/35 bg-white/20">
            <Sparkles className="size-4 text-white" />
          </div>
          <div className="flex min-w-0 flex-col">
            {assistants.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  title="Switch AI Assistant"
                  className="flex min-w-0 cursor-pointer items-center gap-1 text-base leading-5 font-semibold text-white outline-none"
                >
                  <span className="truncate">{selectedAssistant?.name || 'Select assistant'}</span>
                  <ChevronDown className="size-3.5 shrink-0 text-white/80" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  {assistants.map((assistant) => (
                    <button
                      key={assistant.id}
                      type="button"
                      onClick={() => selectAssistant(assistant.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700/60"
                    >
                      <span className="truncate text-gray-800 dark:text-gray-200">{assistant.name}</span>
                      {assistant.id === selectedId && <Check className="size-3.5 shrink-0 text-primary" />}
                    </button>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <h3 className="truncate text-base leading-5 font-semibold text-white">AI Assistant</h3>
            )}
            <p className="text-xs text-white/80">
              {assistants.length > 0 ? 'Online' : 'No assistants created yet'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Minimize"
          className="cursor-pointer px-1 py-1 text-white/90 hover:text-white"
        >
          <Minus className="size-4" />
        </button>
      </div>

      {/* Quick Actions */}
      <div className="border-b border-primary/10 bg-primary/5 px-3 pt-2 pb-3 dark:border-gray-800 dark:bg-gray-800/40">
        <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Quick Actions</p>
        <div className="flex flex-wrap gap-2">
          {QUICK_ACTIONS.map((action) => (
            <button
              key={action}
              type="button"
              onClick={() => send(action)}
              className="cursor-pointer rounded-full bg-primary/10 px-3 py-1 text-[13px] leading-5 text-primary transition-colors hover:bg-primary/20"
            >
              {action}
            </button>
          ))}
        </div>
      </div>

      {/* Chat log */}
      <div
        ref={scrollRef}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-white p-3 dark:bg-gray-900"
      >
        {chat.map((item) => (
          <div
            key={item.id}
            className={cn('flex w-full flex-col gap-1', item.me ? 'items-end' : 'items-start')}
          >
            <div
              className={cn(
                'group relative w-fit max-w-[90%] rounded-lg p-3 text-sm leading-6',
                item.me
                  ? 'rounded-br-sm bg-primary text-white whitespace-pre-wrap'
                  : 'rounded-bl-sm border border-gray-200 text-gray-900 dark:border-gray-700 dark:text-gray-100',
              )}
            >
              {item.me ? (
                item.text
              ) : (
                <div className={aiMarkdownClassName}>
                  <ReactMarkdown
                    remarkPlugins={aiMarkdownPlugins}
                    components={aiMarkdownComponents}
                    skipHtml
                  >
                    {item.text}
                  </ReactMarkdown>
                </div>
              )}

              {!item.me && (
                <button
                  type="button"
                  onClick={() => copyText(item.id, item.text)}
                  title="Copy answer"
                  className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                >
                  {copiedId === item.id ? (
                    <Check className="size-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                </button>
              )}
            </div>
            <p className="px-0.5 text-xs text-gray-500 dark:text-gray-400">
              {formatMessageTime(item.timestamp)}
            </p>
          </div>
        ))}
        {isReplying ? (
          <div className="flex w-full items-center justify-center p-3">
            <Loader variant="blue" />
          </div>
        ) : null}
        {!chat.length && !isReplying ? (
          <p className="p-2 text-center text-xs text-gray-400 dark:text-gray-500">
            Ask a question or pick a Quick Action to get started.
          </p>
        ) : null}
      </div>

      {/* Footer */}
      <div className="relative flex items-center gap-2 border-t border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-800/60">
        <input
          type="text"
          value={text}
          disabled={isReplying}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              send(text);
            }
          }}
          placeholder="Ask AI anything..."
          className="h-[46px] w-full rounded-xl border border-gray-200 bg-white px-3 pr-11 text-sm text-gray-900 shadow-none placeholder:text-gray-500 focus:ring-0 focus-visible:outline-0 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
        />
        <button
          type="button"
          onClick={() => send(text)}
          disabled={isReplying || !text.trim()}
          title="Send"
          className={cn(
            'absolute top-1/2 right-[20px] flex size-[30px] min-w-[30px] -translate-y-1/2 items-center justify-center rounded-full transition-colors',
            isReplying || !text.trim()
              ? 'cursor-not-allowed bg-gray-100 text-gray-400 dark:bg-gray-700 dark:text-gray-500'
              : 'cursor-pointer bg-primary text-white hover:opacity-90',
          )}
        >
          <Send className="size-4" />
        </button>
      </div>
    </aside>
  );
};

export default AiAssistantPanel;
