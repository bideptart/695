import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { inboxes, assistants } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';

export const inboxesRouter = Router();
inboxesRouter.use(requireAuth);

const preChatFieldSchema = z.object({
  name: z.string().min(1).max(60),
  label: z.string().min(1).max(120),
  type: z.enum(['text', 'email']),
  required: z.boolean(),
});

const businessHoursRangeSchema = z.object({
  start: z.string().regex(/^\d{1,2}:\d{2}$/),
  end: z.string().regex(/^\d{1,2}:\d{2}$/),
});

const weeklyScheduleSchema = z
  .object({
    sun: z.array(businessHoursRangeSchema).max(4).optional(),
    mon: z.array(businessHoursRangeSchema).max(4).optional(),
    tue: z.array(businessHoursRangeSchema).max(4).optional(),
    wed: z.array(businessHoursRangeSchema).max(4).optional(),
    thu: z.array(businessHoursRangeSchema).max(4).optional(),
    fri: z.array(businessHoursRangeSchema).max(4).optional(),
    sat: z.array(businessHoursRangeSchema).max(4).optional(),
  })
  .partial();

const inboxBodySchema = z.object({
  name: z.string().min(1).max(200),
  assistantId: z.string().uuid().nullable().optional(),
  isEnabled: z.boolean().optional(),
  welcomeTitle: z.string().min(1).max(200).optional(),
  welcomeTagline: z.string().max(300).optional(),
  greetingMessage: z.string().min(1).max(2000).optional(),
  widgetColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'widgetColor must be a #rrggbb hex value')
    .optional(),
  avatarUrl: z.string().url().nullable().optional(),
  replyTimeText: z.string().max(200).optional(),
  launcherTitle: z.string().max(120).optional(),
  bubblePosition: z.enum(['left', 'right']).optional(),
  preChatFormEnabled: z.boolean().optional(),
  preChatFormFields: z.array(preChatFieldSchema).max(10).optional(),
  allowedDomains: z.string().max(2000).nullable().optional(),
  allowEndConversation: z.boolean().optional(),
  csatEnabled: z.boolean().optional(),
  csatMessage: z.string().min(1).max(500).optional(),
  businessHoursEnabled: z.boolean().optional(),
  businessHoursTimezone: z.string().min(1).max(100).optional(),
  weeklySchedule: weeklyScheduleSchema.optional(),
  awayMessage: z.string().min(1).max(2000).optional(),
});

async function assertAssistantBelongsToAccount(assistantId: string | null | undefined, accountId: string) {
  if (!assistantId) return;
  const assistant = await db.query.assistants.findFirst({
    where: and(eq(assistants.id, assistantId), eq(assistants.accountId, accountId)),
  });
  if (!assistant) throw new HttpError(400, 'BAD_REQUEST', 'assistantId does not belong to this account');
}

function withEmbedSnippet(inbox: typeof inboxes.$inferSelect) {
  return {
    ...inbox,
    embedSnippet: buildEmbedSnippet(inbox.widgetToken),
  };
}

function buildEmbedSnippet(widgetToken: string) {
  return `<script>
  (function(d,s){
    var w=d.createElement(s);
    w.src="https://unified3-ai.mycountrymobile.com/widget.js";
    w.async=true;
    w.setAttribute("data-widget-token","${widgetToken}");
    d.body.appendChild(w);
  })(document,"script");
</script>`;
}

inboxesRouter.get('/', async (req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(inboxes)
      .where(eq(inboxes.accountId, req.accountId!))
      .orderBy(desc(inboxes.createdAt));
    res.json({ success: true, data: rows.map(withEmbedSnippet) });
  } catch (err) {
    next(err);
  }
});

inboxesRouter.get('/:id', async (req, res, next) => {
  try {
    const inbox = await db.query.inboxes.findFirst({
      where: and(eq(inboxes.id, req.params.id), eq(inboxes.accountId, req.accountId!)),
    });
    if (!inbox) throw new HttpError(404, 'NOT_FOUND', 'Inbox not found');
    res.json({ success: true, data: withEmbedSnippet(inbox) });
  } catch (err) {
    next(err);
  }
});

inboxesRouter.post('/', async (req, res, next) => {
  try {
    const body = inboxBodySchema.parse(req.body);
    await assertAssistantBelongsToAccount(body.assistantId, req.accountId!);

    const [created] = await db
      .insert(inboxes)
      .values({ accountId: req.accountId!, channel: 'website', ...body })
      .returning();
    res.status(201).json({ success: true, data: withEmbedSnippet(created) });
  } catch (err) {
    next(err);
  }
});

inboxesRouter.put('/:id', async (req, res, next) => {
  try {
    const body = inboxBodySchema.partial().parse(req.body);
    await assertAssistantBelongsToAccount(body.assistantId, req.accountId!);

    const [updated] = await db
      .update(inboxes)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(inboxes.id, req.params.id), eq(inboxes.accountId, req.accountId!)))
      .returning();
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Inbox not found');
    res.json({ success: true, data: withEmbedSnippet(updated) });
  } catch (err) {
    next(err);
  }
});

inboxesRouter.post('/:id/regenerate-token', async (req, res, next) => {
  try {
    const [updated] = await db
      .update(inboxes)
      .set({ widgetToken: randomUUID(), updatedAt: new Date() })
      .where(and(eq(inboxes.id, req.params.id), eq(inboxes.accountId, req.accountId!)))
      .returning();
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Inbox not found');
    res.json({ success: true, data: withEmbedSnippet(updated) });
  } catch (err) {
    next(err);
  }
});

inboxesRouter.delete('/:id', async (req, res, next) => {
  try {
    const [deleted] = await db
      .delete(inboxes)
      .where(and(eq(inboxes.id, req.params.id), eq(inboxes.accountId, req.accountId!)))
      .returning({ id: inboxes.id });
    if (!deleted) throw new HttpError(404, 'NOT_FOUND', 'Inbox not found');
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});
