import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { conversations, inboxes, messages } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { getWidgetNamespace, conversationRoom } from '../socket/index.js';

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

// Messenger's "Website" conversation list. Restricted to inbox-originated
// (website) conversations for now — admin test-chat / other channels aren't
// meant to show up in the agent inbox.
conversationsRouter.get('/', async (req, res, next) => {
  try {
    const inboxId = req.query.inboxId ? String(req.query.inboxId) : undefined;

    const conditions = [eq(conversations.accountId, req.accountId!)];
    if (inboxId) {
      conditions.push(eq(conversations.inboxId, inboxId));
    }

    const rows = await db
      .select({
        id: conversations.id,
        inboxId: conversations.inboxId,
        assistantId: conversations.assistantId,
        channel: conversations.channel,
        contactName: conversations.contactName,
        contactEmail: conversations.contactEmail,
        aiPaused: conversations.aiPaused,
        startedAt: conversations.startedAt,
        lastMessageAt: conversations.lastMessageAt,
        inboxName: inboxes.name,
      })
      .from(conversations)
      .leftJoin(inboxes, eq(conversations.inboxId, inboxes.id))
      .where(and(...conditions, eq(conversations.channel, 'website')))
      .orderBy(desc(conversations.lastMessageAt));

    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

conversationsRouter.get('/:id/messages', async (req, res, next) => {
  try {
    const conversation = await db.query.conversations.findFirst({
      where: and(eq(conversations.id, req.params.id), eq(conversations.accountId, req.accountId!)),
    });
    if (!conversation) throw new HttpError(404, 'NOT_FOUND', 'Conversation not found');

    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, req.params.id))
      .orderBy(messages.createdAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

const sendMessageSchema = z.object({
  content: z.string().min(1).max(8000),
});

// An agent replying from Messenger. Stored as role 'agent' (distinct from
// the AI's 'assistant' role) and pushed live to the visitor's open widget
// socket, if any — see socket/index.ts conversationRoom. Also pauses the AI
// for this conversation so it doesn't talk over the agent.
conversationsRouter.post('/:id/messages', async (req, res, next) => {
  try {
    const conversation = await db.query.conversations.findFirst({
      where: and(eq(conversations.id, req.params.id), eq(conversations.accountId, req.accountId!)),
    });
    if (!conversation) throw new HttpError(404, 'NOT_FOUND', 'Conversation not found');

    const { content } = sendMessageSchema.parse(req.body);

    const [saved] = await db
      .insert(messages)
      .values({ conversationId: conversation.id, role: 'agent', content })
      .returning();

    await db
      .update(conversations)
      .set({ aiPaused: true, lastMessageAt: new Date() })
      .where(eq(conversations.id, conversation.id));

    getWidgetNamespace()
      ?.to(conversationRoom(conversation.id))
      .emit('chat:agent-message', { message: saved });

    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    next(err);
  }
});

async function setAiPaused(req: any, res: any, next: any, aiPaused: boolean) {
  try {
    const [updated] = await db
      .update(conversations)
      .set({ aiPaused })
      .where(and(eq(conversations.id, req.params.id), eq(conversations.accountId, req.accountId!)))
      .returning();
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Conversation not found');
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

conversationsRouter.post('/:id/pause-ai', (req, res, next) => setAiPaused(req, res, next, true));
conversationsRouter.post('/:id/resume-ai', (req, res, next) => setAiPaused(req, res, next, false));
