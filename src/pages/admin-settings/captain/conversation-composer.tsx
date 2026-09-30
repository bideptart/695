import { useRef, useState } from 'react';
import { Smile, Paperclip, PenLine, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import EmojiPicker, { EmojiStyle, Theme } from 'emoji-picker-react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';

type Mode = 'reply' | 'note';

type Props = {
  disabled?: boolean;
  onSend: (message: string, isPrivate: boolean) => Promise<void> | void;
  signatureName?: string;
};

const ConversationComposer = ({ disabled, onSend, signatureName }: Props) => {
  const [mode, setMode] = useState<Mode>('reply');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [useSignature, setUseSignature] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const isNote = mode === 'note';

  const submit = async () => {
    const body = useSignature && signatureName && !isNote ? `${text.trim()}\n\n— ${signatureName}` : text.trim();
    if (!body || sending || disabled) return;
    setSending(true);
    try {
      await onSend(body, isNote);
      setText('');
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  };

  const insertAtCaret = (chunk: string) => {
    const ta = taRef.current;
    if (!ta) {
      setText((t) => t + chunk);
      return;
    }
    const start = ta.selectionStart ?? text.length;
    const end = ta.selectionEnd ?? text.length;
    setText(text.slice(0, start) + chunk + text.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + chunk.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className={`shrink-0 border-t ${isNote ? 'border-amber-300/60 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-950/20' : 'border-gray-200 bg-gray-50/80 dark:border-gray-700 dark:bg-gray-900'}`}>
      {/* tabs + tools */}
      <div className="flex items-center justify-between px-3 pt-2.5">
        <div className="flex items-center gap-4">
          {(['reply', 'note'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`border-b-2 pb-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === m
                  ? isNote
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                    : 'border-primary text-primary dark:text-blue-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {m === 'reply' ? 'Reply' : 'Private Note'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 text-muted-foreground">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex cursor-not-allowed rounded-md p-1 text-violet-400 opacity-60">
                  <Sparkles className="size-4" />
                </span>
              </TooltipTrigger>
              <TooltipContent>AI assist — coming soon</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="rounded-md p-1 hover:bg-gray-200 dark:hover:bg-gray-800 hover:text-foreground cursor-pointer"
            title={expanded ? 'Shrink' : 'Expand'}
          >
            {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </button>
        </div>
      </div>

      <div className="px-3 pb-3 pt-2">
        <textarea
          ref={taRef}
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={expanded ? 10 : 3}
          placeholder="Shift + enter for new line. Start with '/' to select a Canned Response."
          className={`w-full resize-none rounded-xl border bg-white px-3.5 py-2.5 text-sm text-gray-900 shadow-2xs outline-none transition-all placeholder:text-gray-400 focus:ring-2 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500 ${
            isNote
              ? 'border-amber-400/60 focus:border-amber-500 focus:ring-amber-500/20'
              : 'border-gray-200 dark:border-gray-700 focus:border-primary focus:ring-primary/20'
          }`}
        />

        {!isNote && (
          <p className="mt-2 text-xs text-muted-foreground">
            Message signature is not configured, please configure it in profile settings.{' '}
            <button
              type="button"
              onClick={() => setUseSignature((v) => !v)}
              className="font-medium text-primary dark:text-blue-400 hover:underline cursor-pointer"
            >
              {useSignature ? 'Signature on — click to turn off' : 'Add a one-off signature'}
            </button>
          </p>
        )}

        <div className="mt-2 flex items-center justify-between">
          <TooltipProvider>
            <div className="flex items-center gap-1 text-muted-foreground">
              <Popover>
                <PopoverTrigger className="rounded-md p-1.5 hover:bg-gray-200 dark:hover:bg-gray-800 hover:text-foreground cursor-pointer" title="Emoji">
                  <Smile className="size-4" />
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto border-none p-0 shadow-lg">
                  <EmojiPicker
                    emojiStyle={EmojiStyle.NATIVE}
                    theme={Theme.AUTO}
                    lazyLoadEmojis
                    width={320}
                    height={380}
                    onEmojiClick={(e) => insertAtCaret(e.emoji)}
                  />
                </PopoverContent>
              </Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex cursor-not-allowed rounded-md p-1.5 opacity-40 text-muted-foreground">
                    <Paperclip className="size-4" />
                  </span>
                </TooltipTrigger>
                <TooltipContent>Attachments aren&apos;t supported yet</TooltipContent>
              </Tooltip>
              {!isNote && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setUseSignature((v) => !v)}
                      className={`rounded-md p-1.5 hover:bg-gray-200 dark:hover:bg-gray-800 hover:text-foreground cursor-pointer ${useSignature ? 'text-primary dark:text-blue-400' : ''}`}
                    >
                      <PenLine className="size-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{useSignature ? 'Signature on' : 'Add signature'}</TooltipContent>
                </Tooltip>
              )}
            </div>
          </TooltipProvider>

          {isNote ? (
            <button
              type="button"
              disabled={sending || disabled || !text.trim()}
              onClick={submit}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold shadow-xs transition-all active:scale-[0.98] cursor-pointer disabled:cursor-not-allowed bg-amber-500 hover:bg-amber-600 text-gray-950 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-gray-950 disabled:opacity-40 disabled:hover:bg-amber-500"
            >
              {sending ? 'Adding note...' : 'Add note (CTRL + ↵)'}
            </button>
          ) : (
            <button
              type="button"
              disabled={sending || disabled || !text.trim()}
              onClick={submit}
              className="btn primary inline-flex items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all active:scale-[0.98] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              style={{ background: 'var(--accent, #2563eb)', color: '#ffffff' }}
            >
              {sending ? 'Sending...' : 'Send (CTRL + ↵)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ConversationComposer;
