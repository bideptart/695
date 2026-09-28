# Metering repo — read-only helpers. Nothing here writes to 181.
SSH_HOST ?= mcm-api-new
PY       ?= $(CURDIR)/.venv/bin/python
PYTEST   ?= $(CURDIR)/.venv/bin/pytest

.PHONY: help verify-live venv test lint clean

help:
	@echo "verify-live  compare committed copies against /opt on $(SSH_HOST) (read-only)"
	@echo "venv         create .venv and install test dependencies (gitignored)"
	@echo "test         run the pytest suite (needs the throwaway MySQL container)"
	@echo "lint         byte-compile every script"

# Read-only drift check. Exits non-zero if any tracked file differs from the host.
verify-live:
	@bash tools/verify-live.sh $(SSH_HOST)

venv:
	python3 -m venv .venv
	$(CURDIR)/.venv/bin/pip install --quiet --upgrade pip
	$(CURDIR)/.venv/bin/pip install --quiet -r requirements-dev.txt

test:
	$(PYTEST) -q tests

lint:
	$(PY) -m py_compile cdr-ingest.py usage-meter.py usage_rating_evidence.py \
		cost-meter.py charge-ledger.py usage_meter_extras.py metering_lock.py

clean:
	rm -rf .venv .pytest_cache **/__pycache__
