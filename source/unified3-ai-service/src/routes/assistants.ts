import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import { z as zod } from 'zod';
import { db } from '../db/client.js';
import { assistants, guardrailRules, guidelineRules, conversations, messages, assistantTools, customTools } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { DEFAULT_MODEL, isAllowedModel, type ChatMessage } from '../services/groqClient.js';
import { runAgentTurn } from '../services/agentTurn.js';

export const assistantsRouter = Router();
assistantsRouter.use(requireAuth);

const upsertBodySchema = zod.object({
  sourceAgentId: zod.string().min(1).optional(),
  name: zod.string().min(1).max(200),
  persona: zod.string().max(8000).default(''),
  productName: zod.string().max(200).default(''),
  modelName: zod.string().optional(),
  temperature: zod.number().min(0).max(2).optional(),
  isEnabled: zod.boolean().optional(),
  guardrails: zod.array(zod.string().min(1).max(500)).max(100).default([]),
  guidelines: zod.array(zod.string().min(1).max(500)).max(100).default([]),
});

async function loadAssistantWithRules(assistantId: string, accountId: string) {
  const assistant = await db.query.assistants.findFirst({
    where: and(eq(assistants.id, assistantId), eq(assistants.accountId, accountId)),
  });
  if (!assistant) return null;

  const [guardrails, guidelines] = await Promise.all([
    db.select().from(guardrailRules).where(eq(guardrailRules.assistantId, assistantId)).orderBy(guardrailRules.sortOrder),
    db.select().from(guidelineRules).where(eq(guidelineRules.assistantId, assistantId)).orderBy(guidelineRules.sortOrder),
  ]);

  const toolRows = await db
    .select({ toolId: assistantTools.toolId })
    .from(assistantTools)
    .where(eq(assistantTools.assistantId, assistantId));

  return {
    ...assistant,
    guardrails: guardrails.map((g) => g.text),
    guidelines: guidelines.map((g) => g.text),
    toolIds: toolRows.map((t) => t.toolId),
  };
}

/** Transactionally replaces every guardrail/guideline row for an assistant. */
async function replaceRules(assistantId: string, guardrails: string[], guidelines: string[]) {
  await db.transaction(async (tx) => {
    await tx.delete(guardrailRules).where(eq(guardrailRules.assistantId, assistantId));
    await tx.delete(guidelineRules).where(eq(guidelineRules.assistantId, assistantId));
    if (guardrails.length) {
      await tx.insert(guardrailRules).values(guardrails.map((text, i) => ({ assistantId, text, sortOrder: i })));
    }
    if (guidelines.length) {
      await tx.insert(guidelineRules).values(guidelines.map((text, i) => ({ assistantId, text, sortOrder: i })));
    }
  });
}

// IMPORTANT: this must be registered before the "/:id" routes below, or
// Express will try to treat "by-source-agent" as an :id value.
assistantsRouter.get('/by-source-agent', async (req, res, next) => {
  try {
    const sourceAgentId = String(req.query.sourceAgentId ?? '');
    if (!sourceAgentId) throw new HttpError(400, 'BAD_REQUEST', 'sourceAgentId query param is required');

    const assistant = await db.query.assistants.findFirst({
      where: and(eq(assistants.sourceAgentId, sourceAgentId), eq(assistants.accountId, req.accountId!)),
    });
    if (!assistant) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'No assistant linked to this agent yet' } });
      return;
    }

    const full = await loadAssistantWithRules(assistant.id, req.accountId!);
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.get('/', async (req, res, next) => {
  try {
    const rows = await db.select().from(assistants).where(eq(assistants.accountId, req.accountId!));
    const filtered = req.query.isEnabled === undefined
      ? rows
      : rows.filter((a) => a.isEnabled === (req.query.isEnabled === 'true'));
    res.json({ success: true, data: filtered });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.post('/', async (req, res, next) => {
  try {
    const body = upsertBodySchema.parse(req.body);
    const modelName = body.modelName && isAllowedModel(body.modelName) ? body.modelName : DEFAULT_MODEL;

    const [created] = await db
      .insert(assistants)
      .values({
        accountId: req.accountId!,
        sourceAgentId: body.sourceAgentId,
        name: body.name,
        persona: body.persona,
        productName: body.productName,
        modelName,
        temperature: body.temperature ?? 0.7,
        isEnabled: body.isEnabled ?? true,
      })
      .returning();

    await replaceRules(created.id, body.guardrails, body.guidelines);
    const full = await loadAssistantWithRules(created.id, req.accountId!);
    res.status(201).json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.get('/:id', async (req, res, next) => {
  try {
    const full = await loadAssistantWithRules(req.params.id, req.accountId!);
    if (!full) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.put('/:id', async (req, res, next) => {
  try {
    const body = upsertBodySchema.parse(req.body);
    const modelName = body.modelName && isAllowedModel(body.modelName) ? body.modelName : DEFAULT_MODEL;

    const [updated] = await db
      .update(assistants)
      .set({
        sourceAgentId: body.sourceAgentId,
        name: body.name,
        persona: body.persona,
        productName: body.productName,
        modelName,
        temperature: body.temperature ?? 0.7,
        isEnabled: body.isEnabled ?? true,
        updatedAt: new Date(),
      })
      .where(and(eq(assistants.id, req.params.id), eq(assistants.accountId, req.accountId!)))
      .returning();

    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');

    await replaceRules(updated.id, body.guardrails, body.guidelines);
    const full = await loadAssistantWithRules(updated.id, req.accountId!);
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.patch('/:id/enabled', async (req, res, next) => {
  try {
    const { isEnabled } = zod.object({ isEnabled: zod.boolean() }).parse(req.body);
    const [updated] = await db
      .update(assistants)
      .set({ isEnabled, updatedAt: new Date() })
      .where(and(eq(assistants.id, req.params.id), eq(assistants.accountId, req.accountId!)))
      .returning();
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

const setToolsBodySchema = zod.object({
  toolIds: zod.array(zod.string().uuid()).max(50),
});

// Replaces the full set of tools this assistant may call — not a
// merge/append, matching the guardrails/guidelines replaceRules pattern
// above.
assistantsRouter.put('/:id/tools', async (req, res, next) => {
  try {
    const { toolIds } = setToolsBodySchema.parse(req.body);

    const assistant = await db.query.assistants.findFirst({
      where: and(eq(assistants.id, req.params.id), eq(assistants.accountId, req.accountId!)),
    });
    if (!assistant) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');

    if (toolIds.length) {
      const owned = await db
        .select({ id: customTools.id })
        .from(customTools)
        .where(and(eq(customTools.accountId, req.accountId!)));
      const ownedIds = new Set(owned.map((t) => t.id));
      const invalid = toolIds.filter((id) => !ownedIds.has(id));
      if (invalid.length) throw new HttpError(400, 'BAD_REQUEST', 'One or more toolIds do not belong to this account');
    }

    await db.transaction(async (tx) => {
      await tx.delete(assistantTools).where(eq(assistantTools.assistantId, assistant.id));
      if (toolIds.length) {
        await tx.insert(assistantTools).values(toolIds.map((toolId) => ({ assistantId: assistant.id, toolId })));
      }
    });

    const full = await loadAssistantWithRules(assistant.id, req.accountId!);
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.delete('/:id', async (req, res, next) => {
  try {
    const [deleted] = await db
      .delete(assistants)
      .where(and(eq(assistants.id, req.params.id), eq(assistants.accountId, req.accountId!)))
      .returning({ id: assistants.id });
    if (!deleted) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});

const chatBodySchema = zod.object({
  conversationId: zod.string().uuid().optional(),
  message: zod.string().min(1).max(8000),
});

assistantsRouter.post('/:id/chat', async (req, res, next) => {
  try {
    const body = chatBodySchema.parse(req.body);
    const assistant = await loadAssistantWithRules(req.params.id, req.accountId!);
    if (!assistant) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');
    if (!assistant.isEnabled) throw new HttpError(409, 'ASSISTANT_DISABLED', 'This assistant is disabled');

    let conversationId = body.conversationId;
    let history: ChatMessage[] = [];

    if (conversationId) {
      const priorMessages = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(messages.createdAt);
      history = priorMessages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
    } else {
      const [conversation] = await db
        .insert(conversations)
        .values({
          accountId: req.accountId!,
          assistantId: assistant.id,
          channel: 'admin_test',
        })
        .returning({ id: conversations.id });
      conversationId = conversation.id;
    }

    await db.insert(messages).values({ conversationId, role: 'user', content: body.message });

    const replyContent = await runAgentTurn({
      accountId: req.accountId!,
      assistant,
      history,
      userMessage: body.message,
      onToken: () => {},
    });

    const [saved] = await db
      .insert(messages)
      .values({ conversationId, role: 'assistant', content: replyContent })
      .returning();

    await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));

    res.json({ success: true, data: { conversationId, message: saved } });
  } catch (err) {
    next(err);
  }
});

assistantsRouter.get('/:id/conversations', async (req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.assistantId, req.params.id), eq(conversations.accountId, req.accountId!)))
      .orderBy(conversations.lastMessageAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});
