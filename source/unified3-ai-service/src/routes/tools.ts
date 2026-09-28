import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { customTools } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';

export const toolsRouter = Router();
toolsRouter.use(requireAuth);

// Matches the "function name" identifier rules Groq/OpenAI expect — this is
// sent to the model verbatim as the callable function's name.
const NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/;

const parameterSchema = z.object({
  name: z.string().regex(NAME_PATTERN, 'Parameter names must be a valid identifier'),
  type: z.enum(['string', 'number', 'boolean']),
  description: z.string().max(300).optional(),
  required: z.boolean().optional().default(false),
});

const toolBodySchema = z.object({
  name: z.string().regex(NAME_PATTERN, 'Name must be a valid identifier (letters, numbers, _ and -, starting with a letter or _)'),
  description: z.string().min(1).max(1000),
  method: z.enum(['GET', 'POST', 'PUT']),
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).default({}),
  parameters: z.array(parameterSchema).max(20).default([]),
  isEnabled: z.boolean().optional(),
});

toolsRouter.get('/', async (req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(customTools)
      .where(eq(customTools.accountId, req.accountId!))
      .orderBy(desc(customTools.createdAt));
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

toolsRouter.get('/:id', async (req, res, next) => {
  try {
    const tool = await db.query.customTools.findFirst({
      where: and(eq(customTools.id, req.params.id), eq(customTools.accountId, req.accountId!)),
    });
    if (!tool) throw new HttpError(404, 'NOT_FOUND', 'Action not found');
    res.json({ success: true, data: tool });
  } catch (err) {
    next(err);
  }
});

toolsRouter.post('/', async (req, res, next) => {
  try {
    const body = toolBodySchema.parse(req.body);
    const [created] = await db
      .insert(customTools)
      .values({ accountId: req.accountId!, ...body })
      .returning();
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

toolsRouter.put('/:id', async (req, res, next) => {
  try {
    const body = toolBodySchema.partial().parse(req.body);
    const [updated] = await db
      .update(customTools)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(customTools.id, req.params.id), eq(customTools.accountId, req.accountId!)))
      .returning();
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Action not found');
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

toolsRouter.delete('/:id', async (req, res, next) => {
  try {
    const [deleted] = await db
      .delete(customTools)
      .where(and(eq(customTools.id, req.params.id), eq(customTools.accountId, req.accountId!)))
      .returning({ id: customTools.id });
    if (!deleted) throw new HttpError(404, 'NOT_FOUND', 'Action not found');
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});
