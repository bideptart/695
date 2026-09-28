import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { corsOrigins } from './config/env.js';
import { healthRouter } from './routes/health.js';
import { assistantsRouter } from './routes/assistants.js';
import { conversationsRouter } from './routes/conversations.js';
import { settingsRouter } from './routes/settings.js';
import { inboxesRouter } from './routes/inboxes.js';
import { toolsRouter } from './routes/tools.js';
import { widgetRouter } from './routes/widget.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  // Express auto-generates a weak ETag for every response by default,
  // including these JSON API routes — the browser then sends
  // If-None-Match on the next identical GET (e.g. the conversation list
  // polled every 5s) and can get back a bare 304, serving its OWN stale
  // cached body forever instead of hitting the DB query again. Every route
  // here is either live/polled data or requires auth, so nothing should
  // ever be cached.
  app.disable('etag');
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(cors({ origin: corsOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  // widget.js (the embed loader) and widget-frame.html (the chat UI itself,
  // loaded cross-origin in an iframe on the customer's site) — static, no
  // CORS needed since browsers load <script src>/<iframe src> as direct
  // resource fetches, not XHR. Deliberately no X-Frame-Options/CSP here:
  // this frame MUST be embeddable on arbitrary third-party origins.
  app.use(express.static(path.join(process.cwd(), 'public')));

  app.use(healthRouter);
  app.use('/api/assistants', assistantsRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/inboxes', inboxesRouter);
  app.use('/api/tools', toolsRouter);
  // Knowledge base (routes/documents.ts) is written but not mounted yet —
  // its tables don't exist in the DB and there's no admin UI for it. Mount
  // once that's built end-to-end.
  // Public — embedded on arbitrary customer websites, so this path gets its
  // own permissive CORS instead of the CORS_ORIGINS allowlist above (that
  // middleware already ran and set the restrictive headers; this overrides
  // them for just this router). Real auth is the widget token itself, not
  // origin-checking — see routes/widget.ts.
  app.use('/api/widget', cors({ origin: true, credentials: false }), widgetRouter);

  app.use((_req, res) => {
    res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  app.use(errorHandler);

  return app;
}
