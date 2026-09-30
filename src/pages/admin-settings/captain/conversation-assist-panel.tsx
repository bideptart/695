import { Loader2, MessageSquareReply, RefreshCw, Sparkles } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { timeAgo } from './widget/helpers/time-ago';
import { AssistMessage, messagesSince, sentimentLabel, unansweredCustomerMessageId } from './conversation-assist-rules';
import { AssistEntry } from './use-conversation-assist';

type Props = {
  entry: AssistEntry;
  thread: AssistMessage[];
  onSummarize: () => void;
  onSuggest: () => void;
  onUseReply: (text: string) => void;
};

const SENTIMENT_TONE: Record<string, string> = {
  Positive: 'bg-green-500/10 text-green-600 dark:text-green-400',
  Neutral: 'bg-muted text-muted-foreground',
  Frustrated: 'bg-red-500/10 text-red-600 dark:text-red-400',
};

const SubHeading = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <div className="flex items-center justify-between">
    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</div>
    {action}
  </div>
);

const RefreshButton = ({ label, loading, onClick }: { label: string; loading: boolean; onClick: () => void }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        onClick={onClick}
        disabled={loading}
        aria-label={label}
        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
      >
        <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
      </button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

const StaleNote = ({ count }: { count: number }) =>
  count > 0 ? (
    <span className="text-amber-600 dark:text-amber-400">
      {' '}· {count} new message{count === 1 ? '' : 's'} since
    </span>
  ) : null;

const ConversationAssistPanel = ({ entry, thread, onSummarize, onSuggest, onUseReply }: Props) => {
  const { summary, suggestions } = entry;
  const summaryStale = messagesSince(thread, summary?.last_message_id);
  const suggestStale = messagesSince(thread, suggestions?.last_message_id);
  const customerWaiting = unansweredCustomerMessageId(thread) !== null;
  const hasCustomerMessage = thread.some((m) => m.role === 'visitor' && m.message_type === 'text');
  const sentiment = sentimentLabel(summary?.sentiment);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4">
        <div className="space-y-2">
          <SubHeading
            action={summary && <RefreshButton label="Summarise again" loading={entry.summaryLoading} onClick={onSummarize} />}
          >
            Summary
          </SubHeading>

          {!summary && (
            <button
              type="button"
              onClick={onSummarize}
              disabled={entry.summaryLoading || !hasCustomerMessage}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300 dark:hover:bg-violet-500/20"
            >
              {entry.summaryLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {entry.summaryLoading ? 'Reading the conversation…' : 'Summarise conversation'}
            </button>
          )}
          {!summary && !hasCustomerMessage && (
            <p className="text-[11px] text-muted-foreground">Available once the customer has sent a message.</p>
          )}

          {summary && (
            <div className={`space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-900/40 ${entry.summaryLoading ? 'opacity-60' : ''}`}>
              {(summary.intent || sentiment) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {sentiment && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${SENTIMENT_TONE[sentiment]}`}>{sentiment}</span>
                  )}
                  {summary.intent && <span className="text-[11px] font-semibold text-foreground">{summary.intent}</span>}
                </div>
              )}
              <p className="text-xs leading-relaxed text-foreground">{summary.summary}</p>
              {summary.key_points.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                  {summary.key_points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              {summary.next_step && (
                <p className="text-[11px] text-foreground">
                  <span className="font-semibold">Next step: </span>
                  {summary.next_step}
                </p>
              )}
              <p className="text-[10px] text-muted-foreground">
                Summarised {timeAgo(summary.generated_at)}
                <StaleNote count={summaryStale} />
              </p>
            </div>
          )}
          {entry.summaryError && <p className="text-[11px] text-red-600 dark:text-red-400">{entry.summaryError}</p>}
        </div>

        <div className="space-y-2">
          <SubHeading
            action={
              (suggestions || entry.suggestError) && (
                <RefreshButton label="Draft new replies" loading={entry.suggestLoading} onClick={onSuggest} />
              )
            }
          >
            Suggested replies
          </SubHeading>

          {entry.suggestLoading && !suggestions && (
            <div className="flex items-center gap-2 rounded-lg border border-dashed border-gray-200 px-3 py-3 text-[11px] text-muted-foreground dark:border-gray-700">
              <Loader2 className="size-3.5 animate-spin text-violet-500" />
              Drafting replies…
            </div>
          )}

          {!suggestions && !entry.suggestLoading && (
            <>
              <p className="text-[11px] text-muted-foreground">
                {customerWaiting
                  ? 'The customer is waiting for a reply.'
                  : hasCustomerMessage
                    ? 'Replies are drafted automatically when the customer is waiting.'
                    : 'Available once the customer has sent a message.'}
              </p>
              {hasCustomerMessage && !entry.suggestError && (
                <button
                  type="button"
                  onClick={onSuggest}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                >
                  <Sparkles className="size-3" /> Draft replies now
                </button>
              )}
            </>
          )}

          {suggestions && (
            <div className={`space-y-1.5 ${entry.suggestLoading ? 'opacity-60' : ''}`}>
              {suggestions.suggestions.map((text, i) => (
                <div
                  key={`${suggestions.generated_at}-${i}`}
                  className="group flex items-start gap-2 rounded-lg border border-gray-200 bg-white p-2.5 transition-colors hover:border-primary/50 hover:bg-primary/5 dark:border-gray-700 dark:bg-gray-800"
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <p className="line-clamp-3 flex-1 cursor-default text-xs leading-relaxed text-foreground">{text}</p>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="max-w-xs whitespace-pre-wrap text-xs leading-relaxed">
                      {text}
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => onUseReply(text)}
                        aria-label="Use this reply"
                        className="shrink-0 rounded-md border border-gray-200 p-1.5 text-muted-foreground hover:border-primary hover:bg-primary hover:text-white dark:border-gray-600"
                      >
                        <MessageSquareReply className="size-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left">Use this reply</TooltipContent>
                  </Tooltip>
                </div>
              ))}
              <p className="text-[10px] text-muted-foreground">
                Drafted {timeAgo(suggestions.generated_at)}
                <StaleNote count={suggestStale} />
              </p>
            </div>
          )}

          {entry.suggestError && !entry.suggestLoading && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{entry.suggestError}</p>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
};

export default ConversationAssistPanel;
