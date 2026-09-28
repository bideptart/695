import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { documents, documentChunks } from '../db/schema.js';
import { extractTextFromUrl, extractTextFromPdf, chunkText, ExtractionError } from './textExtraction.js';

const MAX_CHUNKS_PER_DOCUMENT = 300;
const SEARCH_LIMIT = 4;
const MAX_CONTEXT_CHARS = 6000;

/**
 * Runs ingestion for a just-created document row and updates its status —
 * called fire-and-forget from routes/documents.ts (not awaited by the
 * request) since URL fetches and PDF parsing can take longer than an admin
 * should wait on a spinner for. There's no retry/queue: a failure just
 * lands the document in 'failed' with errorMessage set, and the admin
 * re-adds it.
 */
export async function ingestDocument(documentId: string, source: { type: 'url'; url: string } | { type: 'pdf'; buffer: Buffer }): Promise<void> {
  try {
    const document = await db.query.documents.findFirst({ where: eq(documents.id, documentId) });
    if (!document) return;

    const text = source.type === 'url' ? await extractTextFromUrl(source.url) : await extractTextFromPdf(source.buffer);
    const chunks = chunkText(text).slice(0, MAX_CHUNKS_PER_DOCUMENT);

    if (!chunks.length) throw new ExtractionError('No usable text extracted.');

    await db.transaction(async (tx) => {
      await tx.insert(documentChunks).values(
        chunks.map((content, chunkIndex) => ({
          documentId,
          assistantId: document.assistantId,
          chunkIndex,
          content,
        })),
      );
      await tx
        .update(documents)
        .set({ status: 'ready', chunkCount: chunks.length, errorMessage: null, updatedAt: new Date() })
        .where(eq(documents.id, documentId));
    });
  } catch (err) {
    const message = err instanceof ExtractionError ? err.message : 'Something went wrong processing this document.';
    await db.update(documents).set({ status: 'failed', errorMessage: message, updatedAt: new Date() }).where(eq(documents.id, documentId));
  }
}

/**
 * Full-text search over an assistant's ready document chunks — the
 * retrieval half of RAG. Postgres computes to_tsvector on the fly rather
 * than from a stored/indexed column; fine at the chunk volumes a single
 * assistant's knowledge base is expected to have, and keeps the schema
 * (and its migrations) simple. Revisit with a GIN index if that stops
 * being true.
 */
export async function searchKnowledgeBase(assistantId: string, query: string): Promise<string> {
  const trimmed = query.trim();
  if (!trimmed) return '';

  const rows = await db
    .select({ content: documentChunks.content })
    .from(documentChunks)
    .where(
      sql`${documentChunks.assistantId} = ${assistantId}
          and to_tsvector('english', ${documentChunks.content}) @@ plainto_tsquery('english', ${trimmed})`,
    )
    .orderBy(
      sql`ts_rank(to_tsvector('english', ${documentChunks.content}), plainto_tsquery('english', ${trimmed})) desc`,
    )
    .limit(SEARCH_LIMIT);

  if (!rows.length) return '';

  let context = '';
  for (const row of rows) {
    if (context.length + row.content.length > MAX_CONTEXT_CHARS) break;
    context += (context ? '\n\n---\n\n' : '') + row.content;
  }
  return context;
}
