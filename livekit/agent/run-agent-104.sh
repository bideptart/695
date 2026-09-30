#!/bin/bash
# Voice agent worker for 104's self-hosted LiveKit.
cd /root/livekit-service
set -a; . ./.env.104; set +a
exec .venv/bin/python agent.py start
