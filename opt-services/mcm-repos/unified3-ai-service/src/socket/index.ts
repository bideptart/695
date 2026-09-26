import type { Server as HttpServer } from 'node:http';
import type { Namespace } from 'socket.io';
import { Server } from 'socket.io';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { conversations } from '../db/schema.js';
import { authenticateSocketToken } from '../middleware/auth.js';
import { resolveInboxByToken, isOriginAllowed } from '../services/inboxService.js';
import { registerChatHandlers } from './chatHandlers.js';
import { registerWidgetChatHandlers } from './widgetHandlers.js';

export const conversationRoom = (conversationId: string) => `conversation:${conversationId}`;

let widgetNamespaceRef: Namespace | null = null;

/** So REST routes (an agent's Messenger reply) can push straight to the visitor's open widget socket. */
export function getWidgetNamespace(): Namespace | null {
  return widgetNamespaceRef;
}

export function attachSocketServer(httpServer: HttpServer): Server {
  // origin: true (reflect any request origin) instead of the CORS_ORIGINS
  // allowlist used elsewhere — the /widget namespace below is embedded on
  // arbitrary customer websites by design, and Socket.IO applies one CORS
  // policy per server, not per namespace. This does not weaken /chat: that
  // namespace's own handshake middleware still requires a valid staff bearer
  // token regardless of what origin the request came from.
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
  });

  const chatNamespace = io.of('/chat');

  chatNamespace.use(async (socket, next) => {
    const { token, assistantId } = socket.handshake.auth as { token?: string; assistantId?: string };
    if (!assistantId) {
      next(new Error('assistantId is required'));
      return;
    }
    const accountId = await authenticateSocketToken(token);
    if (!accountId) {
      next(new Error('unauthenticated'));
      return;
    }
    socket.data.accountId = accountId;
    socket.data.assistantId = assistantId;
    next();
  });

  chatNamespace.on('connection', (socket) => {
    registerChatHandlers(socket, socket.data.accountId as string, socket.data.assistantId as string);
  });

  const widgetNamespace = io.of('/widget');
  widgetNamespaceRef = widgetNamespace;

  widgetNamespace.use(async (socket, next) => {
    const { widgetToken, origin, conversationId, preview } = socket.handshake.auth as {
      widgetToken?: string;
      origin?: string;
      conversationId?: string;
      preview?: boolean;
    };
    if (!widgetToken) {
      next(new Error('widgetToken is required'));
      return;
    }

    const inbox = await resolveInboxByToken(widgetToken);
    if (!inbox || !inbox.isEnabled) {
      next(new Error('invalid widget'));
      return;
    }
    // origin here must be the real embedding page's origin, threaded through
    // explicitly by widget-frame.html — see routes/widget.ts resolveEmbedOrigin
    // for why socket.handshake.headers.origin can't be trusted for this.
    if (!preview && !isOriginAllowed(inbox, origin)) {
      next(new Error('origin not allowed'));
      return;
    }
    if (!inbox.assistantId) {
      next(new Error('this widget has no assistant assigned yet'));
      return;
    }

    socket.data.accountId = inbox.accountId;
    socket.data.assistantId = inbox.assistantId;
    socket.data.inboxId = inbox.id;

    // Optional: lets the socket receive an agent's Messenger replies pushed
    // to this conversation's room. Validated against the resolved inbox so
    // a socket can't join a conversation it doesn't own.
    if (conversationId) {
      const owns = await db.query.conversations.findFirst({
        where: and(eq(conversations.id, conversationId), eq(conversations.inboxId, inbox.id)),
      });
      if (owns) socket.join(conversationRoom(conversationId));
    }

    next();
  });

  widgetNamespace.on('connection', (socket) => {
    registerWidgetChatHandlers(
      socket,
      socket.data.accountId as string,
      socket.data.assistantId as string,
      socket.data.inboxId as string,
    );
  });

  return io;
}
