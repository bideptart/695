/* The switch itself, as a hook: what it would mean (`body`, for the caller's
 * scroll area) and the action bar's state (`bar`, for its docked footer).
 * See SwitchRunner.tsx for the words of the whole flow.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { ask } from "../BackOffice/quietClient";
import { readFailure } from "../BackOffice/failure";
import { ModeTag, ResultRow as Row } from "./SwitchRunner";
import { MODE_WORD, STRIPE_MODE_KEYS, batches, guardWhy, readPreview, readSwitch, type Guard, type Mode, type PreviewRow, type SwitchResult } from "./paymentModes";

export interface SwitchBar {
  why: string;
  busy: boolean;
  label: string;
  run: () => void;
  done: boolean;
}

/** The preview and results (`body`, for the caller's scroll area) and the action bar's state (`bar`, for its docked footer). */
export const useSwitchRunner = ({
  orgUuid,
  companyUuids,
  to,
  guard,
  needPassword,
  onFinished,
}: {
  orgUuid: string;
  companyUuids: string[];
  to: Mode;
  guard: Guard;
  needPassword: boolean;
  onFinished?: (results: SwitchResult[]) => void;
}): { body: ReactNode; bar: SwitchBar } => {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [consent, setConsent] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, of: 0 });
  const [results, setResults] = useState<SwitchResult[] | null>(null);
  const [runError, setRunError] = useState("");
  const key = companyUuids.join(",");

  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setPreviewError("");
    (async () => {
      const rows: PreviewRow[] = [];
      try {
        for (const part of batches(companyUuids)) {
          rows.push(...readPreview(await ask({ method: "POST", url: "admin/stripe-modes/preview", data: { company_uuids: part, mode: to } })));
          if (cancelled) return;
        }
        setPreview(rows);
      } catch (error) {
        if (!cancelled) setPreviewError(readFailure(error).message || "What the switch would mean could not be worked out.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const movable = useMemo(() => (preview ?? []).filter((row) => !row.unchanged && !row.blocked && !row.problem), [preview]);
  const blocked = useMemo(() => (preview ?? []).filter((row) => row.blocked || row.problem), [preview]);
  const unchanged = useMemo(() => (preview ?? []).filter((row) => row.unchanged), [preview]);
  const needsConsent = movable.some((row) => row.warnings.some((w) => w.needsConsent));

  const run = async () => {
    setRunning(true);
    setRunError("");
    const uuids = movable.map((row) => row.companyUuid);
    const all: SwitchResult[] = [];
    setProgress({ done: 0, of: uuids.length });
    try {
      for (const part of batches(uuids)) {
        const answer = await ask({
          method: "POST",
          url: "admin/stripe-modes/switch",
          data: { company_uuids: part, mode: to, confirm: guard.confirm.trim(), reason: guard.reason.trim(), password: needPassword ? guard.password : undefined, accept_warnings: consent || undefined },
        });
        all.push(...readSwitch(answer));
        setProgress({ done: all.length, of: uuids.length });
      }
    } catch (error) {
      setRunError(readFailure(error).message || "The switch stopped. What was done before it stopped is listed.");
    }
    setResults(all);
    setRunning(false);
    queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.org(orgUuid) });
    queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.companies(orgUuid) });
    queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.history(orgUuid) });
    queryClient.invalidateQueries({ queryKey: ["getCompanyList"] });
    onFinished?.(all);
  };

  const guardProblem = guardWhy(to, { ...guard, needPassword });
  const why = results
    ? ""
    : !preview
      ? previewError || "Working out what the switch would mean…"
      : !movable.length
        ? "None of these companies can be switched now."
        : needsConsent && !consent
          ? "Tick the box above to accept the warnings."
          : guardProblem;

  const body = (
    <div className="flex min-w-0 flex-col gap-3" data-testid="switch-runner">
      {!preview && !previewError ? (
        <div className="flex items-center gap-2 text-[13px] text-grey-700">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Asking Stripe about payments in progress…
        </div>
      ) : null}
      {previewError ? <p role="alert" className="text-[12.5px]! text-[#b42318]">{previewError}</p> : null}

      {preview && !results ? (
        <>
          <p className="text-[13px]! leading-5 text-secondary" data-testid="switch-summary">
            <span className="font-semibold">{movable.length}</span> to move to {MODE_WORD[to].toLowerCase()}
            {blocked.length ? <>, <span className="font-semibold">{blocked.length}</span> cannot be moved now</> : null}
            {unchanged.length ? <>, {unchanged.length} already in {to}</> : null}.
          </p>
          <ul className="flex min-w-0 flex-col rounded-xl border border-[#e4e9f1] px-3" aria-label="What the switch would mean">
            {preview.map((row) => (
              <Row key={row.companyUuid}>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 truncate text-[13px] font-semibold text-secondary">{row.name || row.companyUuid}</span>
                  <ModeTag mode={row.from} />
                  <span aria-hidden="true" className="text-grey-600">→</span>
                  <ModeTag mode={row.to} />
                </div>
                {row.unchanged ? (
                  <span className="text-[12px] text-grey-700">Already in {row.to}.</span>
                ) : row.blocked || row.problem ? (
                  <span className="flex items-start gap-1.5 text-[12px] leading-4 text-[#b42318]">
                    <XCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {row.blocked || row.problem}
                  </span>
                ) : (
                  <>
                    <span className="text-[12px] text-grey-700">
                      Cards now: {row.cardsNow}. Cards in {row.to} afterwards: {row.cardsAfter}
                      {row.customerAfter ? " (its earlier customer comes back)" : ""}.
                    </span>
                    {row.warnings.map((warning) => (
                      <span key={warning.code} className="flex items-start gap-1.5 text-[12px] leading-4 text-[#8a4b08]">
                        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {warning.text}
                      </span>
                    ))}
                  </>
                )}
              </Row>
            ))}
          </ul>
          {needsConsent ? (
            <label className="flex items-start gap-2 rounded-xl border border-[#f5d0a9] bg-[#fff8ef] p-3 text-[12.5px] leading-[18px] text-[#8a4b08]">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#009fc9]" />
              I have read the warnings above and want to switch these companies anyway.
            </label>
          ) : null}
        </>
      ) : null}

      {running ? (
        <div role="status" className="flex items-center gap-2 text-[13px] text-secondary" data-testid="switch-progress">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Switching… {progress.done} of {progress.of}
        </div>
      ) : null}

      {results ? (
        <div className="flex min-w-0 flex-col gap-2" data-testid="switch-results">
          <p className="text-[13px]! font-semibold text-secondary">
            {results.filter((r) => r.done).length} of {results.length} switched to {to}.
          </p>
          <ul className="flex min-w-0 flex-col rounded-xl border border-[#e4e9f1] px-3">
            {results.map((r) => (
              <Row key={r.companyUuid}>
                <span className="flex min-w-0 items-start gap-1.5 text-[12.5px] leading-[18px]">
                  {r.done ? <CheckCircle2 className="mt-px h-4 w-4 shrink-0 text-[#1a7f4b]" aria-hidden="true" /> : <XCircle className="mt-px h-4 w-4 shrink-0 text-[#b42318]" aria-hidden="true" />}
                  <span className="min-w-0">
                    <span className="font-semibold text-secondary">{r.name || r.companyUuid}</span>{" "}
                    {r.done ? `- switched; ${r.cardsParked} card(s) kept aside, ${r.cardsRestored} brought back.` : r.unchanged ? "- already there." : `- not switched: ${r.problem}`}
                  </span>
                </span>
              </Row>
            ))}
          </ul>
          {runError ? <p role="alert" className="text-[12.5px]! text-[#b42318]">{runError}</p> : null}
        </div>
      ) : null}
    </div>
  );
  return { body, bar: { why, busy: running, label: `Move ${movable.length} to ${MODE_WORD[to].toLowerCase()}`, run, done: Boolean(results) } };
};

