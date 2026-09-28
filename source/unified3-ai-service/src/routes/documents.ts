import { Router, type Request } from 'express';
import multer from 'multer';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { assistants, documents } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { ingestDocument } from '../services/knowledgeBase.js';

// mergeParams so :assistantId from the app.ts mount path is visible here.
export const documentsRouter = Router({ mergeParams: true });
documentsRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB, matches floatchat's own PDF cap
});

// mergeParams makes :assistantId available on req.params at runtime, but
// Express's Router() type doesn't know that — this pulls it out with the
// right type instead of casting inline at every call site.
function assistantIdParam(req: Request): string {
  return (req.params as { assistantId: string }).assistantId;
}

async function assertAssistantOwned(assistantId: string, accountId: string) {
  const assistant = await db.query.assistants.findFirst({
    where: and(eq(assistants.id, assistantId), eq(assistants.accountId, accountId)),
  });
  if (!assistant) throw new HttpError(404, 'NOT_FOUND', 'Assistant not found');
  return assistant;
}

documentsRouter.get('/', async (req, res, next) => {
  try {
    await assertAssistantOwned(assistantIdParam(req), req.accountId!);
    const rows = await db
      .select()
      .from(documents)
      .where(eq(documents.assistantId, assistantIdParam(req)))
      .orderBy(desc(documents.createdAt));
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

const urlBodySchema = z.object({ url: z.string().url() });

documentsRouter.post('/url', async (req, res, next) => {
  try {
    await assertAssistantOwned(assistantIdParam(req), req.accountId!);
    const { url } = urlBodySchema.parse(req.body);

    const [created] = await db
      .insert(documents)
      .values({
        accountId: req.accountId!,
        assistantId: assistantIdParam(req),
        sourceType: 'url',
        sourceUrl: url,
        fileName: null,
        status: 'processing',
      })
      .returning();

    res.status(201).json({ success: true, data: created });
    // Fire-and-forget — see services/knowledgeBase.ts ingestDocument doc
    // comment for why this isn't awaited or queued.
    void ingestDocument(created.id, { type: 'url', url });
  } catch (err) {
    next(err);
  }
});

documentsRouter.post('/upload', upload.single('file'), async (req, res, next) => {
  try {
    await assertAssistantOwned(assistantIdParam(req), req.accountId!);
    const file = req.file;
    if (!file) throw new HttpError(400, 'BAD_REQUEST', 'No file uploaded');
    if (file.mimetype !== 'application/pdf') throw new HttpError(400, 'BAD_REQUEST', 'Only PDF files are supported');

    const [created] = await db
      .insert(documents)
      .values({
        accountId: req.accountId!,
        assistantId: assistantIdParam(req),
        sourceType: 'pdf',
        sourceUrl: null,
        fileName: file.originalname,
        status: 'processing',
      })
      .returning();

    res.status(201).json({ success: true, data: created });
    void ingestDocument(created.id, { type: 'pdf', buffer: file.buffer });
  } catch (err) {
    next(err);
  }
});

documentsRouter.delete('/:id', async (req, res, next) => {
  try {
    await assertAssistantOwned(assistantIdParam(req), req.accountId!);
    const [deleted] = await db
      .delete(documents)
      .where(and(eq(documents.id, req.params.id), eq(documents.assistantId, assistantIdParam(req))))
      .returning({ id: documents.id });
    if (!deleted) throw new HttpError(404, 'NOT_FOUND', 'Document not found');
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});

