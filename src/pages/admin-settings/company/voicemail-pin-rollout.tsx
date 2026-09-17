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

// Mirrors REMINDER_COOLDOWN_MS in the backend rollout service.
const REMINDER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

const displayDay = (value: Date) =>
  value.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const reminderBlockedReason = (user: VoicemailPinAdoptionUser) => {
  if (user.reminder_eligible) return '';
  if (user.status === 'configured') return 'PIN is set, so no reminder is needed';
  if (!user.email) return 'No email on file';
  const last = user.last_reminded_at ? new Date(user.last_reminded_at) : null;
  if (!last || Number.isNaN(last.getTime())) return 'Cannot be reminded';
  const next = new Date(last.getTime() + REMINDER_COOLDOWN_MS);
  return `Reminded already · can remind again ${displayDay(next)}`;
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
  const rolloutReady = Boolean(data && data.summary.missing === 0 && data.summary.weak === 0);
  const pendingPeople = useMemo(
    () => data?.users.filter((user) => user.status !== 'configured') || [],
    [data?.users],
  );
  const blockedReasons = useMemo(
    () => new Map((data?.users || []).map((user) => [user.user_uuid, reminderBlockedReason(user)])),
    [data?.users],
  );

  const refresh = async () => {
    setPreview(null);
    setSelected([]);
    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const reminderPreview = useMutation({
    mutationFn: () => previewVoicemailPinReminders(selected),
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
                  Current state: <strong>{data.policy.active ? 'Active' : data.policy.required ? 'Scheduled' : 'Optional'}</strong>
                  {data.policy.required ? ` · ${displayDate(data.policy.enforce_after)}` : ''}
                </p>
              </div>
              <div className="flex min-w-[280px] flex-col gap-2">
                <Input
                  type="datetime-local"
                  value={enforceAt}
                  min={localDateValue(new Date(Date.now() + 24 * 60 * 60 * 1000))}
                  onChange={(event) => setEnforceAt(event.target.value)}
                  disabled={policySave.isPending}
                />
                <div className="flex gap-2">
                  <Button
                    onClick={() => policySave.mutate(true)}
                    disabled={!rolloutReady || !enforceAt || policySave.isPending}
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
                {!rolloutReady ? (
                  <p className="text-xs text-muted-foreground">
                    Scheduling unlocks once everyone has a PIN. Still waiting on{' '}
                    {pendingPeople
                      .slice(0, 3)
                      .map((user) => `${user.name} (Ext. ${user.extension})`)
                      .join(', ')}
                    {pendingPeople.length > 3 ? ` and ${pendingPeople.length - 3} more` : ''}.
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
                  disabled={!selected.length || reminderPreview.isPending}
                >
                  Preview reminders ({selected.length})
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
