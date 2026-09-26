import type { Socket } from 'socket.io';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { assistants, guardrailRules, guidelineRules, conversations, messages } from '../db/schema.js';
import { runAgentTurn } from '../services/agentTurn.js';
import { GroqRateLimitError, type ChatMessage } from '../services/groqClient.js';

interface WidgetAttachment {
  url: string;
  name: string;
  mimeType: string;
}

interface WidgetMessagePayload {
  conversationId?: string;
  message?: string;
  attachment?: WidgetAttachment;
}

async function loadAssistantWithRules(assistantId: string, accountId: string) {
  const assistant = await db.query.assistants.findFirst({
    where: and(eq(assistants.id, assistantId), eq(assistants.accountId, accountId)),
  });
  if (!assistant) return null;

  const [guardrails, guidelines] = await Promise.all([
    db.select().from(guardrailRules).where(eq(guardrailRules.assistantId, assistantId)).orderBy(guardrailRules.sortOrder),
    db.select().from(guidelineRules).where(eq(guidelineRules.assistantId, assistantId)).orderBy(guidelineRules.sortOrder),
  ]);

  return { ...assistant, guardrails: guardrails.map((g) => g.text), guidelines: guidelines.map((g) => g.text) };
}

/**
 * Same shape as socket/chatHandlers.ts (admin test-chat), but scoped to a
 * single inbox + visitor instead of an authenticated staff session — the
 * socket's handshake middleware (see socket/index.ts) has already resolved
 * accountId/assistantId/inboxId from the widget token before this runs.
 */
export function registerWidgetChatHandlers(
  socket: Socket,
  accountId: string,
  assistantId: string,
  inboxId: string,
): void {
  socket.on('chat:message', async (payload: WidgetMessagePayload) => {
    const typedMessage = payload?.message?.trim() ?? '';
    const attachment = payload?.attachment;
    const conversationId = payload?.conversationId;

    if (!typedMessage && !attachment) {
      socket.emit('chat:error', { message: 'Message cannot be empty' });
      return;
    }
    if (!conversationId) {
      socket.emit('chat:error', { message: 'conversationId is required — start a conversation first' });
      return;
    }

    // What the visitor's message bubble shows and what the model reads —
    // an attachment-only send still needs a real string for both.
    const userMessage = typedMessage || (attachment ? `Shared a file: ${attachment.name}` : '');

    try {
      const conversation = await db.query.conversations.findFirst({
        where: and(
          eq(conversations.id, conversationId),
          eq(conversations.accountId, accountId),
          eq(conversations.inboxId, inboxId),
        ),
      });
      if (!conversation) {
        socket.emit('chat:error', { message: 'Conversation not found' });
        return;
      }
      if (conversation.resolvedAt) {
        socket.emit('chat:error', { message: 'This conversation has ended — start a new chat to keep talking.' });
        return;
      }

      if (conversation.aiPaused) {
        // A human agent has taken this conversation over from Messenger —
        // store the visitor's message but don't let the AI jump back in.
        await db.insert(messages).values({
          conversationId,
          role: 'user',
          content: userMessage,
          metadata: attachment ? { attachment } : null,
        });
        await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));
        socket.emit('chat:handed-off', {});
        return;
      }

      const assistant = await loadAssistantWithRules(assistantId, accountId);
      if (!assistant) {
        socket.emit('chat:error', { message: 'Assistant not found' });
        return;
      }
      if (!assistant.isEnabled) {
        socket.emit('chat:error', { message: 'This assistant is currently offline' });
        return;
      }

      const priorMessages = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(messages.createdAt);
      // A human agent's Messenger reply ('agent') reads to the model the
      // same as the AI's own past replies ('assistant') — both are "the
      // business side" of the thread, so a human handing back to the AI
      // doesn't lose that context.
      const history: ChatMessage[] = priorMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant' || m.role === 'agent')
        .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));

      await db.insert(messages).values({
        conversationId,
        role: 'user',
        content: userMessage,
        metadata: attachment ? { attachment } : null,
      });

      const fullReply = await runAgentTurn({
        accountId,
        assistant,
        history,
        userMessage,
        onToken: (delta) => socket.emit('chat:token', { delta }),
      });

      const [saved] = await db
        .insert(messages)
        .values({ conversationId, role: 'assistant', content: fullReply })
        .returning();

      await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));

      socket.emit('chat:done', { message: saved });
    } catch (err) {
      if (err instanceof GroqRateLimitError) {
        socket.emit('chat:error', { message: err.message });
        return;
      }
      console.error('widget chat:message handler error', err);
      socket.emit('chat:error', { message: 'Something went wrong generating a reply' });
    }
  });
}
