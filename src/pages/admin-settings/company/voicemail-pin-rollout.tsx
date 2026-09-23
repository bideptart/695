import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock3, KeyRound, Mail, ShieldCheck, Users } from 'lucide-react';

import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { handleAlert } from '@/lib/utils';
import {
  describeVoicemailPinRolloutError,
  fetchVoicemailPinAdoption,
  previewVoicemailPinReminders,
  saveVoicemailPinRollout,
  sendVoicemailPinReminders,
  type ReminderResult,
  type VoicemailPinAdoptionStatus,
  type VoicemailPinAdoptionUser,
} from '@/lib/voicemail-pin-rollout-api';
import {
  MAX_REMINDERS_PER_REQUEST,
  MIN_SCHEDULE_MS,
  describeReminderVerdict,
  reminderBatch,
  reminderVerdict,
  rolloutGate,
  rolloutState,
} from '@/lib/voicemail-pin-policy';

const QUERY_KEY = ['voicemailPinAdoption'];

const localDateValue = (value: Date) => {
  const offset = value.getTimezoneOffset() * 60000;
  return new Date(value.getTime() - offset).toISOString().slice(0, 16);
};

const displayDate = (value?: string | null) => {
  if (!value) return 'Not scheduled';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not scheduled' : date.toLocaleString();
};

const STATUS_LABEL: Record<VoicemailPinAdoptionStatus, string> = {
  configured: 'Ready',
  missing: 'Missing',
  weak: 'Below minimum',
};

/* Three states, named the way the switch behaves rather than the way the row is
   stored. `required` with no date, or with an unreadable one, is NOT "scheduled"
   — the switch would never start enforcing — so rolloutState calls it optional
   and this page says so. */
const ROLLOUT_STATE_LABEL: Record<ReturnType<typeof rolloutState>, string> = {
  optional: 'Optional',
  scheduled: 'Scheduled',
  active: 'Active',
};

/* Why the reason is recomputed rather than read off `reminder_eligible`.
 *
 * The server sends the flag but not the reason, and this page used to guess the
 * reason back from the row — with its own copy of the seven-day cooldown, its own
 * ordering of the three conditions, and a "Cannot be reminded" fallback for
 * anything it could not explain. A guessed reason that disagrees with the flag
 * beside it is worse than no reason at all.
 *
 * `reminderVerdict` is the server's three conditions in the server's own order,
 * tested against them. The flag is still honoured where the two disagree: the
 * server decides, and a disagreement is a bug worth seeing rather than hiding. */
const reminderBlockedReason = (user: VoicemailPinAdoptionUser, now: Date) => {
  if (user.reminder_eligible) return '';
  const verdict = reminderVerdict(
    { status: user.status, email: user.email, last_reminded_at: user.last_reminded_at },
    now,
  );
  return describeReminderVerdict(verdict) || 'Cannot be reminded';
};

const VoicemailPinRollout = () => {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<ReminderResult | null>(null);
  const [enforceAt, setEnforceAt] = useState(() =>
    localDateValue(new Date(Date.now() + 25 * 60 * 60 * 1000)),
  );

  const { data, isLoading, isError } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchVoicemailPinAdoption,
  });

  useEffect(() => {
    if (data?.policy.enforce_after) setEnforceAt(localDateValue(new Date(data.policy.enforce_after)));
  }, [data?.policy.enforce_after]);

  const eligibleIds = useMemo(
    () => data?.users.filter((user) => user.reminder_eligible).map((user) => user.user_uuid) || [],
    [data?.users],
  );
  const allEligibleSelected = eligibleIds.length > 0 && eligibleIds.every((id) => selected.includes(id));
  const pendingPeople = useMemo(
    () => data?.users.filter((user) => user.status !== 'configured') || [],
    [data?.users],
  );

  /* One clock for the whole render. Read once rather than per row, so two rows
     of the same table cannot be judged against times a few milliseconds apart —
     which is how a cooldown boundary produces two different answers for two
     people reminded in the same batch. */
  const now = useMemo(() => new Date(), [data]);

  const blockedReasons = useMemo(
    () => new Map((data?.users || []).map((user) => [user.user_uuid, reminderBlockedReason(user, now)])),
    [data?.users, now],
  );

  /* The server's own refusals, checked here first so the admin is told why the
     button is disabled instead of being left to click and read an error. The
     server still decides: this only pre-empts the round trip and words it the
     same way. */
  const gate = rolloutGate({
    required: true,
    enforceAt: enforceAt ? new Date(enforceAt).toISOString() : null,
    now,
    summary: data ? { missing: data.summary.missing, weak: data.summary.weak } : null,
    /* Equal on purpose: this page has no newer version to compare against until
       the save comes back. The stale case is caught by the server under FOR
       UPDATE and surfaced through describeVoicemailPinRolloutError. */
    heldVersion: data?.policy.version ?? 0,
    serverVersion: data?.policy.version ?? 0,
  });

  /* A selection larger than the server's per-request cap would promise emails
     that never send: it truncates silently at 100. */
  const batch = reminderBatch(selected);

  const refresh = async () => {
    setPreview(null);
    setSelected([]);
    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const reminderPreview = useMutation({
    mutationFn: () => previewVoicemailPinReminders(batch.send),
    onSuccess: setPreview,
    onError: (error) =>
      handleAlert({ text: describeVoicemailPinRolloutError(error), type: 'error' }),
  });

  const reminderSend = useMutation({
    mutationFn: () => sendVoicemailPinReminders(preview?.users.map((user) => user.user_uuid) || []),
    onSuccess: async (result) => {
      await refresh();
      handleAlert({
        text: `${result.sent || 0} voicemail PIN reminder${result.sent === 1 ? '' : 's'} sent.`,
        type: result.failed?.length ? 'warning' : 'success',
      });
    },
    onError: (error) =>
      handleAlert({ text: describeVoicemailPinRolloutError(error), type: 'error' }),
  });

  const policySave = useMutation({
    mutationFn: (required: boolean) => {
      if (!data) throw new Error('The latest adoption report is not loaded.');
      return saveVoicemailPinRollout({
        required,
        enforce_after: required ? new Date(enforceAt).toISOString() : null,
        version: data.policy.version,
      });
    },
    onSuccess: async (policy) => {
      await refresh();
      handleAlert({
        text: policy.required
          ? `Mandatory voicemail PIN access is scheduled for ${displayDate(policy.enforce_after)}.`
          : 'Mandatory voicemail PIN access is off.',
        type: 'success',
      });
    },
    onError: (error) =>
      handleAlert({ text: describeVoicemailPinRolloutError(error), type: 'error' }),
  });

  if (isLoading) return <Loader />;

  return (
    <AdminPage
      section="Company"
      title="Voicemail PIN rollout"
      description="Help every person create a private PIN, track adoption by office, then schedule mandatory phone access without a surprise lockout."
    >
      {isError || !data ? (
        <div className="p-6 text-sm text-destructive">The adoption report could not be loaded.</div>
      ) : (
        <div className="space-y-6 p-5">
          <div className="grid gap-3 md:grid-cols-4">
            {[
              { label: 'Adoption', value: `${data.summary.adoption_percent}%`, icon: CheckCircle2 },
              { label: 'Ready', value: data.summary.configured, icon: KeyRound },
              { label: 'Need a PIN', value: data.summary.missing + data.summary.weak, icon: Users },
              { label: 'Can be reminded', value: data.summary.reminder_eligible, icon: Mail },
            ].map(({ label, value, icon: ItemIcon }) => (
              <div key={label} className="rounded-xl border bg-background p-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ItemIcon className="h-4 w-4" /> {label}
                </div>
                <div className="mt-2 text-2xl font-semibold">{value}</div>
              </div>
            ))}
          </div>

          <section className="rounded-xl border bg-background p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5" />
                  <h2 className="font-semibold">Mandatory access</h2>
                </div>
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                  The switch starts enforcing only at the scheduled time. Scheduling stays locked until every active extension has a {data.summary.minimum_pin_length}-digit-or-longer PIN.
                </p>
                <p className="mt-2 text-sm">
                  Current state: <strong>{ROLLOUT_STATE_LABEL[rolloutState(data.policy, now)]}</strong>
                  {data.policy.required ? ` · ${displayDate(data.policy.enforce_after)}` : ''}
                </p>
              </div>
              <div className="flex min-w-[280px] flex-col gap-2">
                <Input
                  type="datetime-local"
                  value={enforceAt}
                  min={localDateValue(new Date(now.getTime() + MIN_SCHEDULE_MS))}
                  onChange={(event) => setEnforceAt(event.target.value)}
                  disabled={policySave.isPending}
                />
                <div className="flex gap-2">
                  <Button
                    onClick={() => policySave.mutate(true)}
                    disabled={!gate.allowed || policySave.isPending}
                  >
                    <Clock3 className="mr-2 h-4 w-4" />
                    {data.policy.required ? 'Reschedule' : 'Schedule enforcement'}
                  </Button>
                  {data.policy.required ? (
                    <Button variant="outline" onClick={() => policySave.mutate(false)} disabled={policySave.isPending}>
                      Turn off
                    </Button>
                  ) : null}
                </div>
                {!gate.allowed ? (
                  <p className="text-xs text-muted-foreground">
                    {gate.message}
                    {gate.reason === 'people-without-a-pin' && pendingPeople.length ? (
                      <>
                        {' '}Still waiting on{' '}
                        {pendingPeople
                          .slice(0, 3)
                          .map((user) => `${user.name} (Ext. ${user.extension})`)
                          .join(', ')}
                        {pendingPeople.length > 3 ? ` and ${pendingPeople.length - 3} more` : ''}.
                      </>
                    ) : null}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border bg-background">
            <div className="flex flex-col gap-3 border-b p-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="font-semibold">People</h2>
                <p className="text-sm text-muted-foreground">
                  The report shows readiness only. Administrators never see anyone’s PIN.
                </p>
                {data.summary.reminder_eligible === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {pendingPeople.length === 0
                      ? 'Everyone has a PIN, so there is nobody to remind.'
                      : 'Nobody can be reminded right now. Each person’s row says why.'}
                  </p>
                ) : null}
                {/* The server caps one request at MAX_REMINDERS_PER_REQUEST and
                    truncates the rest without saying so. Said here, before the
                    click, rather than leaving the count on the button to imply
                    everyone selected will be emailed. */}
                {batch.deferred.length ? (
                  <p className="mt-1 text-sm text-amber-700">
                    {MAX_REMINDERS_PER_REQUEST} people can be reminded at a time. The other{' '}
                    {batch.deferred.length} stay selected for a second send.
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelected(allEligibleSelected ? [] : eligibleIds);
                    setPreview(null);
                  }}
                  disabled={!eligibleIds.length}
                >
                  {allEligibleSelected ? 'Clear selection' : 'Select eligible'}
                </Button>
                <Button
                  onClick={() => reminderPreview.mutate()}
                  disabled={!batch.send.length || reminderPreview.isPending}
                >
                  Preview reminders ({batch.send.length})
                </Button>
              </div>
            </div>

            {preview ? (
              <div className="flex flex-col gap-3 border-b bg-muted/40 p-4 md:flex-row md:items-center md:justify-between">
                <p className="text-sm">
                  <strong>{preview.eligible}</strong> email{preview.eligible === 1 ? '' : 's'} will be sent; {preview.skipped} selected user{preview.skipped === 1 ? '' : 's'} will be skipped. Nothing sends until you confirm.
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setPreview(null)}>Cancel</Button>
                  <Button onClick={() => reminderSend.mutate()} disabled={!preview.eligible || reminderSend.isPending}>
                    Confirm and send
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="w-12 p-3">Select</th>
                    <th className="p-3">Person</th>
                    <th className="p-3">Office</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Last reminder</th>
                  </tr>
                </thead>
                <tbody>
                  {data.users.map((user) => (
                    <tr key={user.user_uuid} className="border-t">
                      <td className="p-3">
                        <Checkbox
                          checked={selected.includes(user.user_uuid)}
                          disabled={!user.reminder_eligible}
                          title={blockedReasons.get(user.user_uuid) || undefined}
                          aria-label={`Select ${user.name}`}
                          onCheckedChange={(checked) => {
                            setPreview(null);
                            setSelected((current) =>
                              checked
                                ? Array.from(new Set([...current, user.user_uuid]))
                                : current.filter((id) => id !== user.user_uuid),
                            );
                          }}
                        />
                      </td>
                      <td className="p-3">
                        <div className="font-medium">{user.name}</div>
                        <div className="text-xs text-muted-foreground">Ext. {user.extension} · {user.email || 'No email'}</div>
                      </td>
                      <td className="p-3">{user.site_name}</td>
                      <td className="p-3">
                        <span className={user.status === 'configured' ? 'text-emerald-600' : 'text-amber-600'}>
                          {STATUS_LABEL[user.status]}
                        </span>
                      </td>
                      <td className="p-3 text-muted-foreground">
                        <div>{user.last_reminded_at ? displayDate(user.last_reminded_at) : 'Never'}</div>
                        {blockedReasons.get(user.user_uuid) ? (
                          <div className="text-xs">{blockedReasons.get(user.user_uuid)}</div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </AdminPage>
  );
};

export default VoicemailPinRollout;
