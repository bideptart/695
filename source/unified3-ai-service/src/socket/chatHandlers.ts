import type { Socket } from 'socket.io';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { assistants, guardrailRules, guidelineRules, conversations, messages } from '../db/schema.js';
import { composeSystemPrompt } from '../services/promptComposer.js';
import { runAgentTurn } from '../services/agentTurn.js';
import { GroqRateLimitError, type ChatMessage } from '../services/groqClient.js';

interface ChatMessagePayload {
  conversationId?: string;
  message?: string;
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

export function registerChatHandlers(socket: Socket, accountId: string, assistantId: string): void {
  socket.on('chat:message', async (payload: ChatMessagePayload) => {
    const userMessage = payload?.message?.trim();
    if (!userMessage) {
      socket.emit('chat:error', { message: 'Message cannot be empty' });
      return;
    }

    try {
      const assistant = await loadAssistantWithRules(assistantId, accountId);
      if (!assistant) {
        socket.emit('chat:error', { message: 'Assistant not found' });
        return;
      }
      if (!assistant.isEnabled) {
        socket.emit('chat:error', { message: 'This assistant is disabled' });
        return;
      }

      let conversationId = payload.conversationId;
      let history: ChatMessage[] = [];

      if (conversationId) {
        const existing = await db.query.conversations.findFirst({
          where: and(eq(conversations.id, conversationId), eq(conversations.accountId, accountId)),
        });
        if (!existing) {
          socket.emit('chat:error', { message: 'Conversation not found' });
          return;
        }
        const priorMessages = await db
          .select()
          .from(messages)
          .where(eq(messages.conversationId, conversationId))
          .orderBy(messages.createdAt);
        history = priorMessages
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
      } else {
        const systemPromptSnapshot = composeSystemPrompt(assistant, assistant.guardrails, assistant.guidelines);
        const [created] = await db
          .insert(conversations)
          .values({ accountId, assistantId, channel: 'admin_test', systemPromptSnapshot })
          .returning({ id: conversations.id });
        conversationId = created.id;
        socket.emit('chat:conversation', { conversationId });
      }

      await db.insert(messages).values({ conversationId, role: 'user', content: userMessage });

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
      console.error('chat:message handler error', err);
      socket.emit('chat:error', { message: 'Something went wrong generating a reply' });
    }
  });
}
