//@ts-nocheck
// Master OTP & admin portal access settings.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Info, KeyRound, Plus, ShieldCheck, X } from "lucide-react";
import { getMasterOtp, saveMasterOtp } from "./action";
import PortalAccess from "./PortalAccess";

const ON = "#12805c";
const OFF = "#64748b";
const WARN_FG = "#b42318";

const FIELD =
  "h-10 w-full rounded-lg border border-grey-400 bg-white px-3 text-sm text-secondary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 placeholder:!normal-case placeholder:tracking-normal placeholder:text-grey-600";
const CARD = "rounded-xl border border-[#e5ecf5] bg-white shadow-sm";

const Pill = ({ on, children }: { on: boolean; children: any }) => (
  <span
    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
    style={{
      color: on ? ON : OFF,
      borderColor: on ? "#b7e1cf" : "#d5dbe3",
      background: on ? "#e7f4ef" : "#f3f5f8",
    }}
  >
    <i
      className="h-1.5 w-1.5 rounded-full"
      style={{ background: on ? ON : OFF }}
    />
    {children}
  </span>
);

const Row = ({ label, children }: { label: string; children: any }) => (
  <div className="flex items-start justify-between gap-3 py-2.5">
    <dt className="text-xs font-medium text-grey-600">{label}</dt>
    <dd className="min-w-0 truncate text-right text-sm font-medium text-secondary">
      {children}
    </dd>
  </div>
);

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const looksLikeIp = (value: string) =>
  IPV4.test(value) || (value.includes(":") && /^[0-9a-f:.]+$/i.test(value));

const when = (value?: string | null) =>
  value ? new Date(value).toLocaleString() : "—";

const errorText = (error: any) =>
  error?.response?.data?.message ||
  error?.message ||
  "Could not save the master OTP settings.";

const MasterOtp = () => {
  const queryClient = useQueryClient();
  const {
    data: res,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["masterOtp"],
    queryFn: getMasterOtp,
  });
  const current = res?.data?.result ?? res?.data?.data?.result ?? null;

  const [enabled, setEnabled] = useState(false);
  const [ips, setIps] = useState<string[]>([]);
  const [ipDraft, setIpDraft] = useState("");
  const [otp, setOtp] = useState("");
  const [otpConfirm, setOtpConfirm] = useState("");
  const [showOtp, setShowOtp] = useState(false);

  useEffect(() => {
    if (!current) return;
    setEnabled(Boolean(current.enabled));
    setIps(Array.isArray(current.allowed_ips) ? current.allowed_ips : []);
  }, [current]);

  const mutation = useMutation({
    mutationFn: saveMasterOtp,
    onSuccess: () => {
      toast.success("Master OTP settings saved");
      setOtp("");
      setOtpConfirm("");
      queryClient.invalidateQueries({ queryKey: ["masterOtp"] });
    },
    onError: (error) => toast.error(errorText(error)),
  });

  const addIp = (raw: string) => {
    const ip = raw.trim();
    if (!ip) return;
    if (ip === "*") {
      toast.error(
        'List specific IP addresses. "*" (any address) is not allowed.',
      );
      return;
    }
    if (!looksLikeIp(ip)) {
      toast.error(`"${ip}" is not a valid IP address.`);
      return;
    }
    setIps((list) => (list.includes(ip) ? list : [...list, ip]));
    setIpDraft("");
  };

  const otpProblem =
    otp && !/^\d{6}$/.test(otp)
      ? "The code must be exactly 6 digits."
      : otp && otpConfirm !== otp
        ? "The two codes do not match."
        : "";
  const willHaveCode =
    Boolean(otp) || Boolean(current?.otp_set && current?.source === "admin");
  const enableProblem =
    enabled && !willHaveCode
      ? "Set a master OTP before turning it on."
      : enabled && !ips.length
        ? "Add at least one IP address before turning it on."
        : "";
  const canSave = !mutation.isPending && !otpProblem && !enableProblem;

  const onSave = () => {
    if (!canSave) return;
    mutation.mutate({ enabled, allowed_ips: ips, ...(otp ? { otp } : {}) });
  };

  const yourIp = current?.your_ip;
  const yourIpListed = Boolean(yourIp && ips.includes(yourIp));

  return (
    <section className="h-full w-full overflow-y-auto bg-white">
      <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-primary" />
              <h2 className="!text-xl font-semibold text-secondary">
                Master OTP &amp; access
              </h2>
            </div>
            <p className="mt-1 max-w-[70ch] text-grey-700">
              Who can open this admin portal, and the fixed 6-digit code support
              can use instead of the emailed code when signing in to the
              customer web app.
            </p>
          </div>
          {current && (
            <div className="flex flex-wrap items-center gap-2">
              <Pill on={Boolean(current.enabled)}>
                {current.enabled ? "On" : "Off"}
              </Pill>
              <Pill on={current.source === "admin"}>
                {current.source === "admin"
                  ? "Managed here"
                  : "From server config"}
              </Pill>
            </div>
          )}
        </div>

        {isLoading ? (
          <p className="text-sm text-grey-600">Loading settings…</p>
        ) : isError || !current ? (
          <div className={`${CARD} p-4 text-sm`} style={{ color: WARN_FG }}>
            Could not load the master OTP settings.
          </div>
        ) : (
          <>
            {current.source === "env" && (
              <div className="flex gap-3 rounded-xl border border-[#f5dca8] bg-[#fdf7ea] p-4 text-sm text-[#7a4b00]">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  <strong className="font-semibold">
                    Not managed here yet.
                  </strong>{" "}
                  The server is using the code from its configuration file
                  {current.enabled
                    ? `, allowed from ${current.allowed_ips.length} address${current.allowed_ips.length === 1 ? "" : "es"}`
                    : " (none set)"}
                  . The first save here replaces it, so set a new code when you
                  save.
                </p>
              </div>
            )}

            <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(260px,3fr)]">
              <div className="flex min-w-0 flex-col gap-4">
                <PortalAccess />

                {/* Master OTP settings */}
                <div className={`${CARD} min-w-0`}>
                  <div className="flex items-center justify-between gap-4 p-4 sm:p-5">
                    <div>
                      <h3 className="!text-base font-semibold text-secondary">
                        Master OTP
                      </h3>
                      <p className="mt-0.5 text-sm text-grey-700">
                        When off, only emailed codes work.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label="Use the master OTP"
                      onClick={() => setEnabled((v) => !v)}
                      className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
                      style={{ background: enabled ? ON : "#cbd5e1" }}
                    >
                      <span
                        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
                        style={{ left: enabled ? "22px" : "2px" }}
                      />
                    </button>
                  </div>

                  <div className="border-t border-[#e5ecf5] p-4 sm:p-5">
                    <h3 className="!text-base font-semibold text-secondary">
                      {current.otp_set && current.source === "admin"
                        ? "Change the code"
                        : "Set the code"}
                    </h3>
                    <p className="mt-0.5 text-sm text-grey-700">
                      Exactly 6 digits. The current code is stored hashed and
                      cannot be shown
                      {current.otp_set && current.source === "admin"
                        ? " — leave blank to keep it."
                        : "."}
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
                      <input
                        type={showOtp ? "text" : "password"}
                        inputMode="numeric"
                        autoComplete="new-password"
                        maxLength={6}
                        placeholder="New code"
                        aria-label="New code"
                        value={otp}
                        onChange={(e) =>
                          setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        className={`${FIELD} font-mono tracking-[0.3em]`}
                      />
                      <input
                        type={showOtp ? "text" : "password"}
                        inputMode="numeric"
                        autoComplete="new-password"
                        maxLength={6}
                        placeholder="Repeat code"
                        aria-label="Repeat code"
                        value={otpConfirm}
                        onChange={(e) =>
                          setOtpConfirm(
                            e.target.value.replace(/\D/g, "").slice(0, 6),
                          )
                        }
                        className={`${FIELD} font-mono tracking-[0.3em]`}
                      />
                      <label className="flex cursor-pointer items-center gap-2 text-sm text-grey-700">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          checked={showOtp}
                          onChange={(e) => setShowOtp(e.target.checked)}
                        />
                        Show
                      </label>
                    </div>
                    {otpProblem && (
                      <p
                        className="mt-2 text-xs font-medium"
                        style={{ color: WARN_FG }}
                      >
                        {otpProblem}
                      </p>
                    )}
                  </div>

                  <div className="border-t border-[#e5ecf5] p-4 sm:p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="!text-base font-semibold text-secondary">
                        Allowed IP addresses
                      </h3>
                      <span className="text-xs text-grey-600">
                        {ips.length} listed
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm text-grey-700">
                      The code is refused from any other address. IPv4 or IPv6.
                    </p>

                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        placeholder="e.g. 203.0.113.10"
                        aria-label="IP address"
                        value={ipDraft}
                        onChange={(e) => setIpDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addIp(ipDraft);
                          }
                        }}
                        className={`${FIELD} font-mono sm:max-w-xs`}
                      />
                      <button
                        type="button"
                        onClick={() => addIp(ipDraft)}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-grey-400 bg-white px-4 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary"
                      >
                        <Plus className="h-4 w-4" /> Add
                      </button>
                      {yourIp && !yourIpListed && (
                        <button
                          type="button"
                          onClick={() => addIp(yourIp)}
                          className="inline-flex h-10 items-center justify-center rounded-lg border border-dashed border-grey-400 px-4 text-sm font-medium text-grey-800 hover:border-primary hover:text-primary"
                        >
                          Add my IP ·{" "}
                          <span className="ml-1 font-mono">{yourIp}</span>
                        </button>
                      )}
                    </div>

                    {ips.length ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {ips.map((ip) => (
                          <span
                            key={ip}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5ecf5] bg-grey-100 py-1 pl-2.5 pr-1 font-mono text-[13px] text-secondary"
                          >
                            {ip}
                            {ip === yourIp && (
                              <span className="font-sans text-[11px] font-semibold text-primary">
                                you
                              </span>
                            )}
                            <button
                              type="button"
                              aria-label={`Remove ${ip}`}
                              onClick={() =>
                                setIps((list) => list.filter((x) => x !== ip))
                              }
                              className="rounded p-0.5 text-grey-600 hover:bg-white hover:text-[#b42318]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 rounded-lg border border-dashed border-grey-400 px-3 py-4 text-center text-sm text-grey-600">
                        No addresses listed yet.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-3 rounded-b-xl border-t border-[#e5ecf5] bg-grey-100/60 px-4 py-3 sm:px-5">
                    {enableProblem && (
                      <p
                        className="mr-auto text-xs font-medium"
                        style={{ color: WARN_FG }}
                      >
                        {enableProblem}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={!canSave}
                      onClick={onSave}
                      className="h-10 rounded-lg bg-primary px-6 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {mutation.isPending ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </div>
              </div>

              {/* Current state and how it works */}
              <div className="flex min-w-0 flex-col gap-4">
                <div className={`${CARD} p-4`}>
                  <h3 className="!text-sm font-semibold uppercase tracking-[0.06em] text-grey-700">
                    Master OTP now
                  </h3>
                  <dl className="mt-2 divide-y divide-[#eef2f7]">
                    <Row label="Status">
                      <span style={{ color: current.enabled ? ON : OFF }}>
                        {current.enabled ? "On" : "Off"}
                      </span>
                    </Row>
                    <Row label="Code">
                      {current.otp_set ? "Set" : "Not set"}
                    </Row>
                    <Row label="Code changed">
                      {when(current.otp_changed_at)}
                    </Row>
                    <Row label="Allowed addresses">
                      {current.allowed_ips.length}
                    </Row>
                    <Row label="Last saved by">
                      {current.updated_by_email || "—"}
                    </Row>
                    <Row label="Saved at">{when(current.updated_at)}</Row>
                    <Row label="Your IP">
                      <span className="font-mono">{yourIp || "—"}</span>
                    </Row>
                  </dl>
                </div>

                <div className="rounded-xl border border-[#e5ecf5] bg-grey-100/60 p-4">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    <h3 className="!text-sm font-semibold text-secondary">
                      How it works
                    </h3>
                  </div>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-grey-700">
                    <li>
                      On the customer sign-in screen, the master code is
                      accepted in place of the emailed one.
                    </li>
                    <li>
                      Only from the addresses listed; from anywhere else it is
                      refused and logged.
                    </li>
                    <li>
                      Every use and every change here is logged with the admin
                      and IP.
                    </li>
                    <li>Turn it off when support no longer needs it.</li>
                    <li>
                      Admin portal access is a separate list. A save is tested
                      on the server and only applied if it is valid; your own
                      address can never be removed.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default MasterOtp;
