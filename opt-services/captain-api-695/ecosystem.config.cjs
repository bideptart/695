module.exports = {
  apps: [
    {
      // Captain, the agentic-AI API (FastAPI), for unified.mycountrymobile.com.
      //
      // Replaces the external Node instance on 187.127.150.132, which had no
      // service manager, no git, answered unauthenticated, and served none of
      // the routes this front-end build calls (settings, scenarios, copilot,
      // voice, agents) - so those admin screens got an HTML 404.
      //
      // Same shape as the 695 install, which is the reference for this one.
      name: 'captain-api',
      cwd: '/root/captain-api-py',
      script: '/root/captain-api-py/.venv/bin/uvicorn',
      args: 'app.main:app --host 127.0.0.1 --port 4502',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      env: { PYTHONUNBUFFERED: '1' },
    },
  {
    // Copilot transcript worker: follows a live call over NATS
    // (socket.emitRoom, emitter="transcript" from esl-manager) and coaches the
    // agent. Runs here, on the fleet NATS hub, so it needs NO nats-bridge (the
    // bridge exists only to reach this hub from a separate box such as 254).
    name: 'copilot-transcript-worker',
    cwd: '/root/captain-api-py',
    script: '/root/captain-api-py/.venv/bin/python',
    args: '-m app.workers.copilot_transcript_worker',
    interpreter: 'none',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    watch: false,
    env: { PYTHONUNBUFFERED: '1' },
  },
  ],
};
