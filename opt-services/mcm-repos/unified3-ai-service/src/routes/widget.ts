import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import multer from 'multer';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { conversations, messages, csatResponses } from '../db/schema.js';
import { resolveInboxByToken, isOriginAllowed, type PublicInbox } from '../services/inboxService.js';
import { isWithinBusinessHours, type WeeklySchedule } from '../services/businessHours.js';
import { HttpError } from '../middleware/errorHandler.js';

// Public — visitors on the customer's own website hit this with no session
// of any kind. The widgetToken (an unguessable uuid, never the account or
// assistant id) is the entire auth boundary; see services/inboxService.ts.
export const widgetRouter = Router();

/**
 * The widget frame is served same-origin with this API, so `req.headers.origin`
 * on its own fetches is always this API's own host — never the site it's
 * embedded on. The frame threads the real embedding origin through explicitly
 * (see public/widget.js → widget-frame.html), sent here as this header.
 * `?preview=1` (the admin's live Preview panel, loaded directly with no
 * embedding site at all) skips the domain check entirely — it's gated on
 * knowing the widget token, the same boundary as everything else here.
 */
function resolveEmbedOrigin(req: { headers: Record<string, unknown>; query: Record<string, unknown> }): string | undefined {
  const header = req.headers['x-widget-origin'];
  if (typeof header === 'string' && header) return header;
  return (req.headers.origin as string | undefined) ?? undefined;
}

async function loadInboxOr404(widgetToken: string, origin: string | undefined, isPreview: boolean) {
  const inbox = await resolveInboxByToken(widgetToken);
  if (!inbox || !inbox.isEnabled) throw new HttpError(404, 'NOT_FOUND', 'Widget not found');
  if (!isPreview && !isOriginAllowed(inbox, origin)) {
    throw new HttpError(403, 'FORBIDDEN', 'This domain is not allowed to load this widget');
  }
  return inbox;
}

function withinHours(inbox: PublicInbox): boolean {
  return isWithinBusinessHours(inbox.businessHoursEnabled, inbox.businessHoursTimezone, (inbox.weeklySchedule as WeeklySchedule) ?? {});
}

async function loadConversationOr404(inboxId: string, conversationId: string) {
  const conversation = await db.query.conversations.findFirst({
    where: and(eq(conversations.id, conversationId), eq(conversations.inboxId, inboxId)),
  });
  if (!conversation) throw new HttpError(404, 'NOT_FOUND', 'Conversation not found');
  return conversation;
}

widgetRouter.get('/:widgetToken/config', async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === '1');
    const isOpen = withinHours(inbox);
    res.json({
      success: true,
      data: {
        name: inbox.name,
        isReady: Boolean(inbox.assistantId),
        welcomeTitle: inbox.welcomeTitle,
        welcomeTagline: inbox.welcomeTagline,
        greetingMessage: inbox.greetingMessage,
        widgetColor: inbox.widgetColor,
        avatarUrl: inbox.avatarUrl,
        replyTimeText: isOpen ? inbox.replyTimeText : inbox.awayMessage,
        launcherTitle: inbox.launcherTitle,
        bubblePosition: inbox.bubblePosition,
        preChatFormEnabled: inbox.preChatFormEnabled,
        preChatFormFields: inbox.preChatFormFields,
        allowEndConversation: inbox.allowEndConversation,
        csatEnabled: inbox.csatEnabled,
        csatMessage: inbox.csatMessage,
        isWithinBusinessHours: isOpen,
      },
    });
  } catch (err) {
    next(err);
  }
});

const startConversationSchema = z.object({
  visitorId: z.string().min(1).max(200),
  contactName: z.string().max(200).optional(),
  contactEmail: z.string().email().max(200).optional(),
});

widgetRouter.post('/:widgetToken/conversations', async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === '1');
    if (!inbox.assistantId) throw new HttpError(409, 'NOT_READY', 'This widget has no assistant assigned yet');

    const body = startConversationSchema.parse(req.body);

    // A returning visitor (same browser, same widget) resumes their most
    // recent still-open conversation. A resolved one (they hit "End chat",
    // or an agent closed it) starts fresh instead of reopening a closed
    // thread.
    const existing = await db.query.conversations.findFirst({
      where: and(eq(conversations.inboxId, inbox.id), eq(conversations.visitorId, body.visitorId), isNull(conversations.resolvedAt)),
      orderBy: (row, { desc: descOrder }) => [descOrder(row.startedAt)],
    });
    if (existing) {
      res.json({ success: true, data: { conversationId: existing.id, resumed: true } });
      return;
    }

    const [created] = await db
      .insert(conversations)
      .values({
        accountId: inbox.accountId,
        assistantId: inbox.assistantId,
        inboxId: inbox.id,
        channel: 'website',
        visitorId: body.visitorId,
        contactName: body.contactName,
        contactEmail: body.contactEmail,
      })
      .returning({ id: conversations.id });

    const openingMessage = withinHours(inbox) ? inbox.greetingMessage : inbox.awayMessage;
    if (openingMessage) {
      await db.insert(messages).values({
        conversationId: created.id,
        role: 'assistant',
        content: openingMessage,
      });
    }

    res.status(201).json({ success: true, data: { conversationId: created.id, resumed: false } });
  } catch (err) {
    next(err);
  }
});

widgetRouter.get('/:widgetToken/conversations/:conversationId/messages', async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === '1');
    const conversation = await loadConversationOr404(inbox.id, req.params.conversationId);

    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
      .orderBy(messages.createdAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// Visitor-initiated "End chat". Marks the conversation resolved and — if
// this inbox has CSAT on — the widget follows up by showing the rating
// prompt itself (see public/widget-frame.html); this endpoint doesn't
// return the CSAT question, just flips the resolved flag.
widgetRouter.post('/:widgetToken/conversations/:conversationId/end', async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === '1');
    if (!inbox.allowEndConversation) throw new HttpError(403, 'FORBIDDEN', 'Ending a conversation is disabled for this widget');
    const conversation = await loadConversationOr404(inbox.id, req.params.conversationId);

    if (!conversation.resolvedAt) {
      await db.update(conversations).set({ resolvedAt: new Date() }).where(eq(conversations.id, conversation.id));
    }
    res.json({ success: true, data: { csatEnabled: inbox.csatEnabled, csatMessage: inbox.csatMessage } });
  } catch (err) {
    next(err);
  }
});

const csatBodySchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedback: z.string().max(2000).optional(),
});

widgetRouter.post('/:widgetToken/conversations/:conversationId/csat', async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === '1');
    const conversation = await loadConversationOr404(inbox.id, req.params.conversationId);
    const body = csatBodySchema.parse(req.body);

    await db
      .insert(csatResponses)
      .values({ conversationId: conversation.id, rating: body.rating, feedback: body.feedback })
      .onConflictDoUpdate({
        target: csatResponses.conversationId,
        set: { rating: body.rating, feedback: body.feedback },
      });

    res.status(201).json({ success: true, data: { ok: true } });
  } catch (err) {
    next(err);
  }
});

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_ATTACHMENT_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
]);

const attachmentUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).slice(0, 10);
      cb(null, `${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, ALLOWED_ATTACHMENT_MIME.has(file.mimetype));
  },
});

// Visitor file/image attachment. Stored on local disk under public/uploads
// (served statically by app.ts) rather than a blob store — no S3/GCS
// bucket is configured for this service, and widget attachments are small
// and short-lived enough that this is a reasonable tradeoff for now.
widgetRouter.post(
  '/:widgetToken/conversations/:conversationId/attachments',
  attachmentUpload.single('file'),
  async (req, res, next) => {
    try {
      const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === '1');
      await loadConversationOr404(inbox.id, req.params.conversationId);

      const file = req.file;
      if (!file) throw new HttpError(400, 'BAD_REQUEST', 'No file uploaded, or its type is not allowed');

      res.status(201).json({
        success: true,
        data: {
          url: `/uploads/${file.filename}`,
          name: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
