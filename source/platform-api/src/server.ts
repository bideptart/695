import { createApp } from './app';
import { config } from './config/env';
import { closePools } from './db/pool';
import { expireStaleApprovals } from './services/approvals';
import { expireImpersonations } from './modules/impersonation';

function start(): void {
  const c = config(); // throws BootRefusal on a missing or shared ADMIN_JWT_SECRET
  const { app, routes } = createApp();

  const ungated = routes.filter((r) => r.permission === null && !r.isPublic && !r.isSelfService);
  if (ungated.length > 0) {
    throw new Error(`${ungated.length} route(s) reached the server with no capability declared.`);
  }

  const server = app.listen(c.port, () => {
    process.stdout.write(
      `platform-api listening on ${c.port}: ${routes.length} routes, ` +
        `${routes.filter((r) => r.permission !== null).length} behind a permission key\n`,
    );
  });

  const sweep = setInterval(() => {
    void expireStaleApprovals().catch(() => undefined);
    void expireImpersonations().catch(() => undefined);
  }, 60_000);
  sweep.unref();

  // Graceful, but not for ever: a connection that will not close must not keep
  // a deploy waiting. Stop taking new work, let what is in flight finish, and
  // give up after the grace period.
  const graceMs = Number(process.env['SHUTDOWN_GRACE_MS'] ?? 15_000);
  let stopping = false;
  const stop = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    process.stdout.write(`${signal}: shutting down, ${String(graceMs)}ms grace\n`);
    clearInterval(sweep);
    const forced = setTimeout(() => {
      process.stderr.write('shutdown grace expired with requests still in flight; exiting anyway\n');
      process.exit(1);
    }, graceMs);
    forced.unref();
    server.close(() => {
      void closePools().finally(() => {
        clearTimeout(forced);
        process.exit(0);
      });
    });
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}

try {
  start();
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
