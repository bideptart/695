# Timers for platform-api's scheduled jobs

**Nothing in this folder is installed anywhere, and every timer here is
disabled.** These are files in a git repository. Copying them to
`/etc/systemd/system` and enabling them is a deliberate act that needs the
owner's approval, because four of these five jobs can change what a real
customer experiences.

They are shaped like the meters this platform already runs (`/opt/cdr-ingest.py`
and `/opt/usage-meter.py` on systemd timers): a timer starts a short-lived
process, the process does one thing, and it prints one line of JSON.

---

## The five jobs

| Timer | Runs | What it does | Safe to enable today? |
|---|---|---|---|
| `platform-api-rollup.timer` | 02:30 daily | Collects yesterday's figures into the fact tables | **Yes.** It only reads, and writes to its own fact tables |
| `platform-api-report-tick.timer` | every 10 minutes | Renders due scheduled reports into `report_outbox` | **Yes.** It delivers nothing to anybody |
| `platform-api-fraud.timer` | every hour at :15 | Evaluates the fraud rules and raises alerts | **Yes, while automatic restriction is off** — and it is off on every rule. Turning that on is a separate decision |
| `platform-api-dunning.timer` | 06:15 daily | Advances the dunning ladder one step | **Only while dunning is in shadow mode**, which is the default. In `enforce` it restricts and suspends real customers |
| `platform-api-invoice-run.timer` | 03:00 on the 1st | Builds draft invoices for the closed month | **Not as shipped.** It has no `--month`, so it will fail. Read the note below |

## What every one of them will not do

- **They cannot run twice.** Each takes a MySQL `GET_LOCK` for the whole run. A
  second runner is **refused, not queued**, and exits **3**. The unit files say
  `SuccessExitStatus=0 3`, so systemd does not report that as a failure — it is
  the lock working. A crashed holder's lock is released when its connection
  drops, so a killed job does not block the next one.
- **They do not retry.** `Restart=no`. A job that failed is a job somebody
  should read the journal for, not one that should quietly run four more times.
- **They print no stack traces.** A stack can carry a connection string, and a
  journal is not the place for one.

## Before enabling anything

1. The service must be built and installed at `/opt/platform-api`, owned by a
   `platform-api` user that is not root.
2. `/etc/platform-api/env` must hold the configuration, mode 0600, owned by that
   user. `env.example` in the repository root lists every variable.
3. The migrations must be applied. `npm run migrate -- status` shows what is.
4. **Run the job by hand once and read what it says**, before any timer starts it:

   ```bash
   sudo -u platform-api /usr/bin/node /opt/platform-api/dist/src/cli/tick.js rollup
   ```

5. Only then:

   ```bash
   sudo cp platform-api-rollup.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now platform-api-rollup.timer
   systemctl list-timers 'platform-api-*'
   ```

## The invoice run needs a month

`platform-api-invoice-run.service` has no `--month`, on purpose: a monthly
billing job that guesses which month to bill is a job that will one day bill the
wrong one. Before enabling it, either give the unit an explicit month through a
drop-in, or leave it disabled and start the run from the console, which is what
`POST /invoices/runs` is for. The first real run should be one organisation, read
by a person, before anything is issued in bulk.

## Turning one off

```bash
sudo systemctl disable --now platform-api-dunning.timer
```

The lock is released with the process, so disabling a timer mid-run is safe: the
next run finds no lock held.

## Reading what happened

```bash
journalctl -u platform-api-rollup.service -n 50 --output cat
```

Each run prints one line of JSON: the job, the lock it took, whether it ran or
found another runner, when it started and finished, and what it did.
