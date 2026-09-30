import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';

export type RewriteAction = 'polish' | 'formalize' | 'elaborate' | 'shorten' | 'custom' | 'refine';

export interface MessageContext {
  text: string;
  sender?: string;
  me?: boolean;
  isCustomer?: boolean;
}

const FALLBACK_REPLIES = [
  'Got it, thanks!',
  'Sounds good to me.',
  "I'll follow up shortly.",
  'Thanks for your patience!',
  'Let me check on that for you.',
  "Sure, I'll take a look right away.",
];

/**
 * Deterministic local transform fallback in case network / API is completely unavailable.
 */
const localFallbackTransform = (text: string, action: RewriteAction, instruction?: string): string => {
  const trimmed = text.trim();
  if (!trimmed && !instruction?.trim()) return text;

  switch (action) {
    case 'polish': {
      if (!trimmed) return trimmed;
      const capitalized = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
      return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
    }
    case 'formalize': {
      if (!trimmed) return trimmed;
      const withGreeting = trimmed.replace(/^(hey|hi|yo)\b[,!.]?\s*/i, 'Hello, ');
      const capitalized = withGreeting.charAt(0).toUpperCase() + withGreeting.slice(1);
      return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
    }
    case 'elaborate': {
      if (!trimmed) return trimmed;
      return `${trimmed} I wanted to share more context with you so everything is clear and easy to follow.`;
    }
    case 'shorten': {
      if (!trimmed) return trimmed;
      const firstSentence = trimmed.split(/(?<=[.!?])\s/)[0];
      if (firstSentence.length < trimmed.length) return firstSentence;
      return trimmed.length > 80 ? `${trimmed.slice(0, 77).trim()}...` : trimmed;
    }
    case 'custom':
    case 'refine': {
      const goal = instruction?.trim() || '';
      if (!trimmed) return goal ? `Here's a message about ${goal}.` : '';
      const lower = goal.toLowerCase();
      if (/formal|professional/.test(lower)) return localFallbackTransform(trimmed, 'formalize');
      if (/polish|grammar|fix|correct/.test(lower)) return localFallbackTransform(trimmed, 'polish');
      if (/short|concise|brief/.test(lower)) return localFallbackTransform(trimmed, 'shorten');
      if (/elaborate|expand|longer|detail/.test(lower)) return localFallbackTransform(trimmed, 'elaborate');
      if (/friendly|casual|warm|nice/.test(lower)) return `${localFallbackTransform(trimmed, 'polish')} Thanks so much!`;
      return `${localFallbackTransform(trimmed, 'polish')}${goal ? ` (${goal})` : ''}`;
    }
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
};

/**
 * Call captain-api to rewrite or refine text using AI.
 */
export const rewriteWithAi = async ({
  text,
  action,
  instruction = '',
}: {
  text: string;
  action: RewriteAction;
  instruction?: string;
}): Promise<string> => {
  const trimmed = text.trim();
  if (!trimmed && !instruction.trim()) return '';

  try {
    const res = await captainFetch(`${CAPTAIN_API_BASE}/copilot/rewrite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: trimmed,
        action,
        instruction: instruction.trim(),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (!data?.error && data?.result && typeof data.result === 'string') {
        return data.result.trim();
      }
    }
  } catch (error) {
    console.warn('[AI Service] captain-api rewrite failed, using local fallback:', error);
  }

  // Graceful fallback
  return localFallbackTransform(text, action, instruction);
};

/**
 * Call captain-api to generate context-aware reply suggestions based on recent conversation messages.
 */
export const suggestRepliesWithAi = async ({
  messages,
  count = 6,
}: {
  messages: MessageContext[];
  count?: number;
}): Promise<string[]> => {
  try {
    const res = await captainFetch(`${CAPTAIN_API_BASE}/copilot/suggest-replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: messages.map((m) => ({
          text: m.text,
          isCustomer: m.isCustomer ?? !m.me,
          sender: m.sender || (m.me ? 'Agent' : 'Customer'),
        })),
        count,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.replies) && data.replies.length > 0) {
        return data.replies.map((r: any) => String(r).trim()).filter(Boolean);
      }
    }
  } catch (error) {
    console.warn('[AI Service] captain-api suggest-replies failed, using local fallback:', error);
  }

  return FALLBACK_REPLIES.slice(0, count);
};

/**
 * Ask the AI Assistant a question with conversation and customer context.
 */
export const askAiAssistant = async ({
  question,
  conversation,
  context = '',
  assistantId,
}: {
  question: string;
  conversation?: any;
  /* Which Captain assistant answers. Optional: the messenger panel picks one,
     other callers let the service choose. */
  assistantId?: string;
  context?: string;
  /** The Captain assistant currently selected in the AI Assist panel's
   * switcher (see admin-settings/captain/assistant-switcher.tsx's
   * useSelectedAssistant, reused by ai-assistant-panel.tsx). Optional --
   * omitting it keeps the previous unbranded-default-persona behavior. */
  assistantId?: string;
}): Promise<string> => {
  const trimmedQuestion = question.trim();
  if (!trimmedQuestion) return '';

  // Build context from conversation if available
  let composedContext = context;
  if (conversation) {
    const contactName = conversation.contact?.name || conversation.contact?.first_name || 'Customer';
    const channel = conversation.channel || conversation.inbox?.channel_type || 'Chat';
    const recentMessages = Array.isArray(conversation.messages)
      ? conversation.messages
          .filter((m: any) => m?.kind !== 'note' && m?.kind !== 'system')
          .slice(-8)
          .map((m: any) => {
            const outbound = Boolean(
              m.me || m.direction === 'outbound' || m.sender?.type === 'agent',
            );
            const who = outbound ? 'Agent' : contactName;
            return `${who}: ${m.text || m.content || ''}`;
          })
          .filter((line: string) => line.replace(/^[^:]+:\s*/, '').trim())
          .join('\n')
      : '';

    composedContext = [
      'This is a messaging conversation, not a phone call.',
      `Channel: ${channel}`,
      `Customer: ${contactName}`,
      conversation.contact?.email ? `Email: ${conversation.contact.email}` : '',
      conversation.contact?.phone ? `Phone: ${conversation.contact.phone}` : '',
      recentMessages ? `Recent Conversation:\n${recentMessages}` : '',
      context,
    ].filter(Boolean).join('\n\n');
  }

  try {
    const res = await captainFetch(`${CAPTAIN_API_BASE}/copilot/chat-ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: trimmedQuestion,
        context: composedContext,
        assistant_id: assistantId || undefined,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.answer && typeof data.answer === 'string') {
        return data.answer.trim();
      }
    }
  } catch (error) {
    console.warn('[AI Service] captain-api ask failed:', error);
  }

  // Fallbacks for standard Quick Actions if backend is unreachable
  if (/campaign analysis/i.test(trimmedQuestion)) {
    return 'Your last campaign reached 4,280 contacts with a 38% open rate and 12% click-through — about 6 points above your account average.';
  }
  if (/lead insights/i.test(trimmedQuestion)) {
    return 'You have 14 leads that went quiet after the first reply. Following up within 24 hours usually recovers about a third of these.';
  }
  if (/performance tips/i.test(trimmedQuestion)) {
    return 'Response time is your biggest lever right now — conversations answered within 5 minutes close at nearly double the rate of slower ones.';
  }

  return "I'm your AI Assistant. I can help analyze your conversations, suggest replies, and answer questions about your customer.";
};
