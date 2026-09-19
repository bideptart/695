import { useCallback, useEffect, useState } from 'react';
import { getEnv } from '@/lib/utils';

/**
 * Internal sign-up leads review - a deliberate stopgap.
 *
 * The leads themselves live behind `/api/admin/leads`, which is guarded by
 * the internal admin console's own JWT (models/Admin/Admin.ts), not the
 * ordinary company-user session this app signs people in with. That console
 * is a separate application; this page exists so the leads are readable
 * before a tab is added over there.
 *
 * Because the credential is different, none of this goes through the app's
 * shared apiClient (which would attach the wrong token): it signs in against
 * /api/admin/login itself and keeps the answer in sessionStorage only, never
 * localStorage, since an admin token is more powerful than a user session.
 *
 * Not linked from any navigation, and mounted as its own top-level route so
 * it inherits none of the authenticated shell's company-scoped providers.
 */

const TOKEN_KEY = 'mcm_admin_leads_token';
const STATUSES = ['open', 'contacted', 'converted', 'lost'] as const;
const FILTERS = [
  { value: 'open', label: 'Open only' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'lost', label: 'Lost' },
  { value: 'converted', label: 'Converted (signed up)' },
  { value: 'all', label: 'Everything' },
];

interface Lead {
  uuid: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  plan_uuid: string | null;
  path: string | null;
  status: string;
  created_at: string;
  converted_at: string | null;
}

const apiBase = () => String(getEnv().VITE_API_BASE_URL || '').replace(/\/$/, '');

const readToken = () => {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

/** The server's envelope is { success, data: { message, result } }; the token
    and the rows both sit under result, but read defensively either way. */
const resultOf = (body: any) => body?.data?.result ?? body?.result ?? body?.data ?? null;

const messageOf = (body: any, fallback: string) =>
  String(body?.message || body?.data?.message || body?.error?.message || fallback);

const when = (raw: string | null) => {
  if (!raw) return '-';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '-' : at.toLocaleString();
};

const LeadsReview = () => {
  const [token, setToken] = useState(readToken);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [rows, setRows] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [filter, setFilter] = useState('open');
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [savingUuid, setSavingUuid] = useState('');

  const signOut = useCallback(() => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable; the token in state is dropped either way */
    }
    setToken('');
    setRows([]);
    setTotal(0);
  }, []);

  const signIn = async () => {
    setLoginError('');
    setSigningIn(true);
    try {
      const res = await fetch(`${apiBase()}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = await res.json().catch(() => null);
      const fresh = String(resultOf(body)?.token || '');
      if (!res.ok || !fresh) {
        setLoginError(messageOf(body, res.status === 401 ? 'Those details were not accepted.' : 'Sign-in failed.'));
        return;
      }
      try {
        sessionStorage.setItem(TOKEN_KEY, fresh);
      } catch {
        /* the token still works for this render; it just will not survive a reload */
      }
      setPassword('');
      setToken(fresh);
    } catch (error: any) {
      setLoginError(`Could not reach the admin API: ${error?.message || 'request failed'}`);
    } finally {
      setSigningIn(false);
    }
  };

  const load = useCallback(
    async (current: string, status: string) => {
      if (!current) return;
      setLoading(true);
      setListError('');
      try {
        const res = await fetch(`${apiBase()}/api/admin/leads/list?status=${encodeURIComponent(status)}&page=1&limit=200`, {
          headers: { Authorization: `Bearer ${current}` },
        });
        if (res.status === 401) {
          signOut();
          setLoginError('That admin session has expired. Sign in again.');
          return;
        }
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          /* The capture hook and this route ship together; until the patch is
             applied the route genuinely is not there, and saying so plainly
             beats an empty table that looks like "no leads yet". */
          setListError(
            res.status === 404
              ? 'The leads API is not deployed yet (404). Apply backend-patches/default-api/apply-leads.sh first.'
              : messageOf(body, `The leads could not be read (${res.status}).`),
          );
          setRows([]);
          return;
        }
        const result = resultOf(body);
        setRows(Array.isArray(result?.rows) ? result.rows : []);
        setTotal(Number(result?.total) || 0);
      } catch (error: any) {
        setListError(`Could not reach the admin API: ${error?.message || 'request failed'}`);
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [signOut],
  );

  useEffect(() => {
    if (token) load(token, filter);
  }, [token, filter, load]);

  const setStatus = async (lead: Lead, next: string) => {
    setSavingUuid(lead.uuid);
    try {
      const res = await fetch(`${apiBase()}/api/admin/leads/status/${encodeURIComponent(lead.uuid)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: next }),
      });
      if (res.status === 401) {
        signOut();
        setLoginError('That admin session has expired. Sign in again.');
        return;
      }
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setListError(messageOf(body, `That status could not be saved (${res.status}).`));
        return;
      }
      /* Re-read rather than patching in place: the row may now fall outside
         the current filter (open -> converted), and the list should agree. */
      await load(token, filter);
    } catch (error: any) {
      setListError(`Could not reach the admin API: ${error?.message || 'request failed'}`);
    } finally {
      setSavingUuid('');
    }
  };

  const name = (lead: Lead) => [lead.first_name, lead.last_name].filter(Boolean).join(' ');

  return (
    <div className="min-h-screen bg-[#eef1f8] px-4 py-8 text-[#1e2a3d]">
      <div className="mx-auto w-full max-w-5xl">
        <div className="mb-4 rounded-lg border border-[#fdd] bg-[#fde9e9] px-4 py-3 text-[13px] font-semibold text-[#d32f2f]">
          Internal tool - sign-up leads. Not for customers, and not linked from any menu.
        </div>

        {!token ? (
          <div className="mx-auto w-full max-w-md rounded-2xl border border-[#dfe5f0] bg-white p-7 shadow-sm">
            <h1 className="m-0 text-[21px] font-extrabold tracking-[-0.03em]">Admin sign-in</h1>
            <p className="mt-2 mb-5 text-[13px] leading-relaxed text-[#4a5670]">
              Use your internal admin console credentials. These are not the same as a company user
              sign-in, and the token is kept for this tab only.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!signingIn && email.trim() && password) signIn();
              }}
            >
              <label className="mb-3 block">
                <span className="mb-1.5 block text-[12px] font-bold text-[#4a5670]">Email</span>
                <input
                  type="email"
                  className="w-full rounded-lg border border-[#dfe5f0] px-3 py-2 text-[13px] outline-none focus-visible:border-[#2563eb]"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                />
              </label>
              <label className="mb-4 block">
                <span className="mb-1.5 block text-[12px] font-bold text-[#4a5670]">Password</span>
                <input
                  type="password"
                  className="w-full rounded-lg border border-[#dfe5f0] px-3 py-2 text-[13px] outline-none focus-visible:border-[#2563eb]"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </label>
              {loginError ? (
                <p className="mb-3 rounded-lg bg-[#fde9e9] px-3 py-2 text-[12.5px] font-semibold text-[#d32f2f]">
                  {loginError}
                </p>
              ) : null}
              <button
                type="submit"
                className="h-10 w-full rounded-[11px] bg-[#2563eb] text-[13.5px] font-semibold text-white disabled:opacity-50"
                disabled={signingIn || !email.trim() || !password}
              >
                {signingIn ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#dfe5f0] bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="m-0 text-[21px] font-extrabold tracking-[-0.03em]">Sign-up leads</h1>
                <p className="mt-1 mb-0 text-[13px] text-[#4a5670]">
                  People who verified their email but have not finished creating an account.
                  {total ? ` ${total} row${total === 1 ? '' : 's'}.` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  className="rounded-lg border border-[#dfe5f0] px-3 py-2 text-[13px]"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  aria-label="Status filter"
                >
                  {FILTERS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="rounded-lg border border-[#dfe5f0] bg-[#f6f8fc] px-3 py-2 text-[13px] font-semibold text-[#4a5670]"
                  onClick={() => load(token, filter)}
                  disabled={loading}
                >
                  {loading ? 'Loading...' : 'Refresh'}
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-[#dfe5f0] bg-white px-3 py-2 text-[13px] font-semibold text-[#4a5670]"
                  onClick={signOut}
                >
                  Sign out
                </button>
              </div>
            </div>

            {listError ? (
              <p className="mb-4 rounded-lg bg-[#fde9e9] px-3 py-2 text-[12.5px] font-semibold text-[#d32f2f]">
                {listError}
              </p>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#dfe5f0] text-left text-[12px] font-bold uppercase tracking-wide text-[#6b7891]">
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Started</th>
                    <th className="py-2 pr-3">Path</th>
                    <th className="py-2 pr-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((lead) => (
                    <tr key={lead.uuid} className="border-b border-[#eaeef6]">
                      <td className="py-2.5 pr-3 font-semibold">{lead.email}</td>
                      <td className="py-2.5 pr-3">
                        {name(lead) || <span className="text-[#93a0b8]">not captured</span>}
                      </td>
                      <td className="py-2.5 pr-3 text-[#4a5670]">{when(lead.created_at)}</td>
                      <td className="py-2.5 pr-3 text-[#4a5670]">{lead.path || '-'}</td>
                      <td className="py-2.5 pr-3">
                        <select
                          className="rounded-lg border border-[#dfe5f0] px-2 py-1.5 text-[12.5px]"
                          value={STATUSES.includes(lead.status as any) ? lead.status : 'open'}
                          onChange={(e) => setStatus(lead, e.target.value)}
                          disabled={savingUuid === lead.uuid}
                          aria-label={`Status for ${lead.email}`}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && !loading && !listError ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[13px] text-[#6b7891]">
                        No leads in this view.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LeadsReview;
