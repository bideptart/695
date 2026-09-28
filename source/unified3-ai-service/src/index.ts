import { createServer } from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { attachSocketServer } from './socket/index.js';

const app = createApp();
const httpServer = createServer(app);
attachSocketServer(httpServer);

httpServer.listen(env.PORT, () => {
  console.log(`unified3-ai-service listening on port ${env.PORT} (${env.NODE_ENV})`);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});
