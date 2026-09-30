#!/bin/bash
# Voice agent worker for 695's own LiveKit.
cd /root/livekit-service
set -a; . ./.env.695; set +a
exec .venv/bin/python agent.py start
