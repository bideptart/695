//@ts-nocheck
// Admin portal IP allowlist card.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Globe2, Plus, X } from "lucide-react";
import { getPortalAccess, savePortalAccess } from "./action";

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const looksLikeIp = (value: string) =>
  IPV4.test(value) || (value.includes(":") && /^[0-9a-f:.]+$/i.test(value));
const when = (value?: string | null) =>
  value ? new Date(value).toLocaleString() : "—";

const FIELD =
  "h-10 w-full rounded-lg border border-grey-400 bg-white px-3 text-sm text-secondary outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 placeholder:!normal-case placeholder:tracking-normal placeholder:text-grey-600";

const STATE_STYLE = {
  applied: {
    label: "Applied",
    fg: "#12805c",
    bg: "#e7f4ef",
    border: "#b7e1cf",
  },
  pending: {
    label: "Applying…",
    fg: "#8a5a00",
    bg: "#fdf7ea",
    border: "#f5dca8",
  },
  failed: {
    label: "Not applied",
    fg: "#b42318",
    bg: "#fbeaea",
    border: "#f1c4c0",
  },
  unknown: {
    label: "Unknown",
    fg: "#64748b",
    bg: "#f3f5f8",
    border: "#d5dbe3",
  },
};

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

const PortalAccess = () => {
  const queryClient = useQueryClient();
  const {
    data: res,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["portalAccess"],
    queryFn: getPortalAccess,
    refetchInterval: (query) => {
      const r = query.state.data;
      const s = r?.data?.result ?? r?.data?.data?.result;
      return s?.apply_state === "pending" ? 3000 : false;
    },
  });
  const current = res?.data?.result ?? res?.data?.data?.result ?? null;

  const [ips, setIps] = useState<string[]>([]);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (current)
      setIps(Array.isArray(current.allowed_ips) ? current.allowed_ips : []);
  }, [current?.updated_at, current?.available]);

  const mutation = useMutation({
    mutationFn: savePortalAccess,
    onSuccess: () => {
      toast.success("Saved. Applying to the server…");
      queryClient.invalidateQueries({ queryKey: ["portalAccess"] });
    },
    onError: (error) =>
      toast.error(
        error?.response?.data?.message ||
          error?.message ||
          "Could not save the access list.",
      ),
  });

  const yourIp = current?.your_ip;
  const add = (raw: string) => {
    const ip = raw.trim();
    if (!ip) return;
    if (!looksLikeIp(ip)) {
      toast.error(`"${ip}" is not a valid IP address.`);
      return;
    }
    setIps((list) => (list.includes(ip) ? list : [...list, ip]));
    setDraft("");
  };

  const dirty = current ? !sameList(ips, current.allowed_ips || []) : false;
  const problem = !ips.length
    ? "The list cannot be empty."
    : yourIp && !ips.includes(yourIp)
      ? `Your address (${yourIp}) must stay on the list.`
      : "";
  const canSave = dirty && !problem && !mutation.isPending;
  const state = STATE_STYLE[current?.apply_state] || STATE_STYLE.unknown;

  return (
    <div className="min-w-0 rounded-xl border border-[#e5ecf5] bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-primary" />
            <h3 className="!text-base font-semibold text-secondary">
              Admin portal access
            </h3>
          </div>
          <p className="mt-0.5 text-sm text-grey-700">
            Only these IP addresses can open this admin portal. Separate from
            the master OTP addresses.
          </p>
        </div>
        {current?.available && (
          <span
            className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold"
            style={{
              color: state.fg,
              background: state.bg,
              borderColor: state.border,
            }}
          >
            {state.label}
          </span>
        )}
      </div>

      <div className="border-t border-[#e5ecf5] p-4 sm:p-5">
        {isLoading ? (
          <p className="text-sm text-grey-600">Loading access list…</p>
        ) : isError || !current ? (
          <p className="text-sm text-[#b42318]">
            Could not load the access list.
          </p>
        ) : !current.available ? (
          <p className="text-sm text-grey-700">
            Not set up on this server yet. The access list is still managed in
            the nginx configuration.
          </p>
        ) : (
          <>
            {current.apply_state === "failed" && current.apply_message && (
              <p className="mb-3 rounded-lg border border-[#f1c4c0] bg-[#fbeaea] px-3 py-2 text-xs text-[#7a2420]">
                The last save was not applied, so the previous list is still in
                force: {current.apply_message}
              </p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                placeholder="e.g. 203.0.113.10"
                aria-label="IP address to allow"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add(draft);
                  }
                }}
                className={`${FIELD} font-mono sm:max-w-xs`}
              />
              <button
                type="button"
                onClick={() => add(draft)}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-grey-400 bg-white px-4 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary"
              >
                <Plus className="h-4 w-4" /> Add
              </button>
              {yourIp && !ips.includes(yourIp) && (
                <button
                  type="button"
                  onClick={() => add(yourIp)}
                  className="inline-flex h-10 items-center justify-center rounded-lg border border-dashed border-grey-400 px-4 text-sm font-medium text-grey-800 hover:border-primary hover:text-primary"
                >
                  Add my IP · <span className="ml-1 font-mono">{yourIp}</span>
                </button>
              )}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {ips.map((ip) => {
                const mine = ip === yourIp;
                return (
                  <span
                    key={ip}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5ecf5] bg-grey-100 py-1 pl-2.5 pr-1 font-mono text-[13px] text-secondary"
                  >
                    {ip}
                    {mine && (
                      <span className="font-sans text-[11px] font-semibold text-primary">
                        you
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={
                        mine
                          ? "Your own address cannot be removed"
                          : `Remove ${ip}`
                      }
                      title={
                        mine
                          ? "Your own address cannot be removed"
                          : `Remove ${ip}`
                      }
                      disabled={mine}
                      onClick={() =>
                        setIps((list) => list.filter((x) => x !== ip))
                      }
                      className="rounded p-0.5 text-grey-600 hover:bg-white hover:text-[#b42318] disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-grey-600">
              {ips.length} address{ips.length === 1 ? "" : "es"} · last saved by{" "}
              {current.updated_by_email || "—"} · {when(current.updated_at)}
            </p>
          </>
        )}
      </div>

      {current?.available && (
        <div className="flex flex-wrap items-center justify-end gap-3 rounded-b-xl border-t border-[#e5ecf5] bg-grey-100/60 px-4 py-3 sm:px-5">
          {problem ? (
            <p className="mr-auto text-xs font-medium text-[#b42318]">
              {problem}
            </p>
          ) : dirty ? (
            <p className="mr-auto text-xs text-grey-700">
              Unsaved changes. Takes effect a few seconds after saving.
            </p>
          ) : null}
          {dirty && (
            <button
              type="button"
              onClick={() => setIps(current.allowed_ips || [])}
              className="h-10 rounded-lg border border-grey-400 bg-white px-4 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            disabled={!canSave}
            onClick={() => mutation.mutate({ allowed_ips: ips })}
            className="h-10 rounded-lg bg-primary px-6 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mutation.isPending ? "Saving…" : "Save access list"}
          </button>
        </div>
      )}
    </div>
  );
};

export default PortalAccess;
