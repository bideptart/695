#!/bin/bash
cd /opt/captain-api-695
set -a; . ./.env; set +a
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 4502
