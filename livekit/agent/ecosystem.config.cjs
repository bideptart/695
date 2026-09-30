module.exports = {
  apps: [
    {
      // Captain's voice agent. captain-api reaches it at
      // LIVEKIT_SERVICE_URL=http://localhost:8002.
      //
      // This is ONLY the health/control API. The part that actually answers a
      // call is the worker below - main.py says so itself: "Runs as a separate
      // FastAPI process alongside the LiveKit worker (agent.py)". Running this
      // alone gives a service that looks healthy and never takes a call.
      name: 'livekit-service',
      cwd: '/root/livekit-service',
      script: '/root/livekit-service/.venv/bin/uvicorn',
      args: 'main:app --host 127.0.0.1 --port 8002',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      // The voice agent worker. It dials OUT to LiveKit Cloud and waits to be
      // dispatched to a room by agent name, so it needs no inbound port - which
      // is why "nothing is listening" is not a symptom of it being down.
      // Silero VAD is pre-downloaded (`agent.py download-files`) so the first
      // real call does not pay for the model fetch.
      name: 'livekit-agent',
      cwd: '/root/livekit-service',
      script: '/root/livekit-service/.venv/bin/python',
      args: 'agent.py start',
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      env: { PYTHONUNBUFFERED: '1' },
    },
  ],
};
