# dialplan-router

The program FreeSWITCH asks for the dialplan on every call, under version
control for the first time. Read `PROVENANCE.md` before anything else.

- `running/` — the files exactly as they run on 181 (reliablesite). Commit 1
  and commit 2 are byte-identical to the host; nothing of ours is in them.
- `router/admission.py` — new sibling module: emergency matching and the
  service-state decision.
- `patch_admission.py` — the anchored patcher. Check-only by default.
- `apply-admission.sh` — the deploy script, in this platform's established
  shape (check, marker, backup, rollback, verify).
- `verify-live` — read-only drift check against the host.
- `tests/` — pytest. `.venv/bin/python -m pytest tests -q`

## Running the suites on 215

The Go toolchain is installed but **not on `PATH`**. The 22 September audit
could not compile or run either Go bundle for that reason and had to read the
source instead. It is here:

```
export PATH=/usr/local/go/bin:$PATH     # go1.23.12
```

Then, from each worktree:

```
cd /home/ucaas/wt-call-manager-api-enforcement && go build ./...          && go vet ./...          && go test -race ./...
cd /home/ucaas/wt-fs-xml-api-enforcement      && go build ./internal/... && go vet ./internal/... && go test -race ./internal/...
```

`fs-xml-api`'s `main.go` imports the private `bitbucket.org/capanicus/monorepo`
module, which cannot be fetched from 215, so `./...` fails there and
`./internal/...` is the whole of the testable tree.

Python, from this repository:

```
python3 -m venv .venv && .venv/bin/pip install pytest pymysql
.venv/bin/python -m pytest tests -q
```

Nothing here is deployed. 181 was read-only throughout. No call was placed and
no emergency number was dialled.
