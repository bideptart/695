import { FC, useEffect, useId, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as yup from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import { CalendarPlus, ClipboardCopy, Eye, EyeOff, RefreshCw, Users } from 'lucide-react';
import {
  getNextFiveMinute,
  getTodayInTimeZone,
  getZonedDateParts,
  handleAlert,
} from '@/lib/utils';
import { createEventAndTask, createMeeting, meetingDetailList } from '@/services/api';
import countryList from '@/lib/countries.json';
import { useVideoAccess } from '@/lib/video-access';
import InviteMembersModal from '../send-invites/invite-members';
import { getApiErrorMessage } from '../lib/list-feedback';
import { HubModal, Toggle } from '../hub/primitives';
import ParticipantPicker, {
  memberKey,
  toInviteMember,
  type InviteGuest,
  type InviteMember,
} from '../hub/participant-picker';
import { SCHEDULE_COUNTRIES, SCHEDULE_DURATIONS } from './constant';
import '@/styles/video-redesign.css';
import '../hub/hub.css';

export type ScheduleMode = 'create' | 'edit' | 'duplicate';

interface ScheduleMeetingProps {
  /** Close callback (kept under its old name for existing callers). */
  setDrawerState: (open: boolean) => void;
  initialData?: { meetingId?: string } & Record<string, any>;
  onSuccess?: () => void;
  mode?: ScheduleMode;
  /** `modal`: the prototype's centred modal. `drawer`: body + footer only, for a host drawer. */
  variant?: 'modal' | 'drawer';
}

const pad = (n: number | string) => String(n).padStart(2, '0');
const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
const DESCRIPTION_MAX = 500;

const browserZone = () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return tz;
};

const gmtOffset = (zone: string) => {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName')?.value;
    return part && part !== 'GMT' ? part : 'GMT+0:00';
  } catch {
    return '';
  }
};

const allZones = (): string[] => {
  try {
    const list = (Intl as any)?.supportedValuesOf?.('timeZone');
    if (Array.isArray(list) && list.length) return list;
  } catch {
    /* fall through */
  }
  return Array.from(
    new Set(
      (countryList as any[]).flatMap((c: any) => (c?.timezones || []).map((t: any) => t?.zoneName)),
    ),
  ).filter(Boolean) as string[];
};

/** "YYYY-MM-DD" and HH/MM of "now" in `zone`, rounded up to the next 5 minutes. */
const nextSlot = (zone: string) => {
  const raw = getTodayInTimeZone(zone) || '';
  const [datePart = '', timePart = ''] = raw.split(',').map((s: string) => s.trim());
  const [h = '0', m = '0'] = timePart.split(':');
  // some engines print midnight as "24"
  const nowHour = (parseInt(h, 10) || 0) % 24;
  let hour = nowHour;
  const minute = parseInt(m, 10) || 0;
  const rounded = getNextFiveMinute(minute);
  let date = datePart;
  if (rounded === 0 && minute > 55) {
    hour = (hour + 1) % 24;
    if (hour === 0 && date) {
      const d = new Date(`${date}T00:00:00`);
      d.setDate(d.getDate() + 1);
      date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  }
  return { date, hour24: pad(hour), minute: pad(rounded), nowHour, nowMinute: minute };
};

const schema = yup.object().shape({
  name: yup
    .string()
    .required('Meeting topic is required.')
    .min(2, 'Meeting topic must be at least 2 characters.')
    .max(200, 'Meeting topic must be at most 200 characters.')
    .matches(/^\S.*\S$|^\S$/, 'Remove leading or trailing spaces.'),
  meeting_date: yup.string().required('Meeting date is required.'),
  hour24: yup.string().required('Start time is required.'),
  minute: yup.string().required('Start time is required.'),
  timezone: yup.string().required('Timezone is required.'),
  need_password: yup.boolean(),
  pin: yup.string().when('need_password', {
    is: true,
    then: () =>
      yup
        .string()
        .required('A meeting password is required.')
        .min(4, 'Password must be at least 4 characters.')
        .max(12, 'Password must be at most 12 characters.')
        .matches(/^\S+$/, 'Password cannot contain spaces.'),
    otherwise: () => yup.string(),
  }),
});

const generatePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(8);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
};

const ScheduleMeeting: FC<ScheduleMeetingProps> = ({
  setDrawerState,
  initialData,
  onSuccess,
  mode,
  variant = 'drawer',
}) => {
  const resolvedMode: ScheduleMode = mode || (initialData?.meetingId ? 'edit' : 'create');
  const isEdit = resolvedMode === 'edit';
  const sourceId = initialData?.meetingId;
  const formId = useId();
  const queryClient = useQueryClient();
  const access = useVideoAccess();
  const canInvite = access.can('meeting.invite');
  const [duration, setDuration] = useState<number>(Number(initialData?.duration) || 15);
  const [showPin, setShowPin] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  const close = () => setDrawerState(false);

  const form = useForm<any>({
    defaultValues: {
      name: '',
      meeting_date: '',
      hour24: '',
      minute: '',
      timezone: '',
      country: '',
      description: '',
      allowHost: false,
      reminder: true,
      need_password: false,
      pin: '',
      members: [] as InviteMember[],
      inviteOthers: [] as InviteGuest[],
    },
    resolver: yupResolver(schema),
  });
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    formState: { errors },
  } = form;

  const [timezone, country, meetingDate, hour24, minute, description, needPassword, pin] = watch([
    'timezone',
    'country',
    'meeting_date',
    'hour24',
    'minute',
    'description',
    'need_password',
    'pin',
  ]);
  const members: InviteMember[] = watch('members') || [];
  const guests: InviteGuest[] = watch('inviteOthers') || [];

  /* ---------- prefill (edit / duplicate) ---------- */
  const { data: detailRows, isError: detailFailed } = useQuery({
    queryKey: ['meetingDetailInfo', sourceId],
    queryFn: () => meetingDetailList({ meetingId: sourceId }),
    enabled: !!sourceId && resolvedMode !== 'create',
    select: (data: any) => data?.data?.data?.result,
  });
  // If the detail call fails, fall back to the list row we were opened with.
  const detail = (Array.isArray(detailRows) ? detailRows[0] : detailRows) || (detailFailed ? initialData : undefined);

  useEffect(() => {
    if (prefilled) return;
    if (resolvedMode !== 'create' && !detail) return;
    const zone = detail?.timezone || browserZone();
    setValue('timezone', zone);
    const slot = nextSlot(zone);
    if (resolvedMode === 'edit') {
      const zoned = getZonedDateParts(detail?.startUtc, zone);
      if (zoned) {
        setValue('meeting_date', `${zoned.year}-${pad(zoned.month)}-${pad(zoned.day)}`);
        setValue('hour24', pad(zoned.hours));
        setValue('minute', pad(zoned.minutes - (zoned.minutes % 5)));
      }
    } else {
      setValue('meeting_date', slot.date);
      setValue('hour24', slot.hour24);
      setValue('minute', slot.minute);
    }
    if (detail) {
      setValue('name', detail?.name || '');
      setValue('allowHost', detail?.allowHost === 'Y');
      setValue('need_password', !!detail?.password);
      setValue('pin', detail?.password || '');
      setValue('description', String(detail?.description || '').slice(0, DESCRIPTION_MAX));
      setValue('reminder', !!detail?.reminder);
      setDuration(Number(detail?.duration) || 15);
      const people: any[] =
        detail?.members?.[0]?.user_detail ||
        (Array.isArray(detail?.members) ? detail.members.filter((p: any) => p?.invited !== false) : []);
      setValue(
        'members',
        people
          .filter((p) => String(p?.type).toUpperCase() === 'USER')
          .map((p) => toInviteMember({ ...p, user_uuid: p?.userId || p?.user_uuid })),
      );
      setValue(
        'inviteOthers',
        people
          .filter((p) => String(p?.type).toUpperCase() === 'GUEST')
          .map((p) => ({ email: p?.email || '', name: p?.name || '', type: 'GUEST', user_uuid: '' })),
      );
      const match = (countryList as any[]).find((c: any) =>
        c?.timezones?.some((t: any) => t?.zoneName === detail?.timezone),
      );
      if (match && SCHEDULE_COUNTRIES.some((c) => c.value === match.isoCode)) {
        setValue('country', match.isoCode);
      }
    }
    setPrefilled(true);
  }, [detail, prefilled, resolvedMode]);

  /* ---------- timezone list ---------- */
  const zones = useMemo(() => allZones().sort(), []);
  const zoneOptions = useMemo(() => {
    const countryZones: string[] =
      (countryList as any[])
        .find((c: any) => c?.isoCode === country)
        ?.timezones?.map((t: any) => t?.zoneName)
        .filter(Boolean) || [];
    const list = countryZones.length ? countryZones : zones;
    const withCurrent = timezone && !list.includes(timezone) ? [timezone, ...list] : list;
    return withCurrent.map((z) => ({ value: z, label: `${z} (${gmtOffset(z)})` }));
  }, [country, zones, timezone]);

  /* ---------- time pickers (12h UI over a 24h value) ---------- */
  const h24 = parseInt(hour24 || '0', 10) || 0;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const hour12 = ((h24 + 11) % 12) + 1;
  const now = nextSlot(timezone || browserZone());
  const isToday = !!meetingDate && meetingDate === now.date;
  const to24 = (h: number, p: string) => (p === 'PM' ? (h % 12) + 12 : h % 12);
  const hourDisabled = (h: number) => isToday && to24(h, ampm) < now.nowHour;
  const minuteDisabled = (m: string) => isToday && h24 === now.nowHour && Number(m) < now.nowMinute;

  const setTime = (h: number, p: string) => setValue('hour24', pad(to24(h, p)), { shouldValidate: true });

  /* ---------- save ---------- */
  const afterSave = (calendarSynced: boolean) => {
    queryClient.invalidateQueries({ queryKey: ['upcomingList'] });
    queryClient.invalidateQueries({ queryKey: ['upcomingInvitedList'] });
    queryClient.invalidateQueries({ queryKey: ['meetingDetailInfo'] });
    queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'], refetchType: 'all' });
    onSuccess?.();
    close();
    handleAlert({
      text: calendarSynced
        ? isEdit
          ? 'Meeting updated successfully'
          : 'Meeting scheduled successfully'
        : isEdit
          ? "Meeting updated, but the calendar couldn't be synced."
          : "Meeting scheduled, but the calendar couldn't be synced.",
      type: calendarSynced ? 'success' : 'warning',
    });
  };

  const { mutate: syncCalendar, isPending: isSyncing } = useMutation({
    mutationFn: createEventAndTask,
    onSuccess: () => afterSave(true),
    onError: () => afterSave(false),
  });

  const { mutate: saveMeeting, isPending: isSaving } = useMutation({
    mutationFn: createMeeting,
    onSuccess: (response: any, variables: any) => {
      const meetingId = response?.data?.data?.result?.meetingId || variables?.meetingId;
      if (!meetingId) {
        afterSave(false);
        return;
      }
      // One toast for the whole chain: shown once the calendar sync settles.
      syncCalendar({ ...variables, meetingId, referenceId: meetingId, source: 'CALENDAR' });
    },
    onError: (error: any) => {
      handleAlert({
        text: getApiErrorMessage(
          error,
          isEdit
            ? "Couldn't update the meeting. Please try again."
            : "Couldn't schedule the meeting. Please try again.",
        ),
        type: 'error',
      });
    },
  });

  const busy = isSaving || isSyncing;

  const onSubmit = (data: any) => {
    const startTime = `${data.meeting_date} ${data.hour24}:${data.minute}:00`;
    const zoneNow = nextSlot(data.timezone);
    if (
      data.meeting_date < zoneNow.date ||
      (data.meeting_date === zoneNow.date &&
        Number(data.hour24) * 60 + Number(data.minute) < zoneNow.nowHour * 60 + zoneNow.nowMinute)
    ) {
      form.setError('minute', { message: 'Pick a start time in the future.' });
      return;
    }
    const existing = new Set(
      isEdit ? (initialData?.members || []).map((m: any) => String(m?.user_uuid || m?.userId || '')) : [],
    );
    const people = [...(data.members || []), ...(data.inviteOthers || [])].map((p: any) => {
      const id = String(p?.user_uuid || p?.userId || '');
      return { ...p, user_uuid: id, invitation_sent: !!id && existing.has(id) };
    });
    const wantsReminder = !!data.reminder;
    const eventTaskId = isEdit ? detail?.eventTaskId || initialData?.eventTaskId : undefined;
    saveMeeting({
      name: data.name,
      startTime,
      timezone: data.timezone,
      duration,
      allowHost: data.allowHost ? 'Y' : 'N',
      ...(data.need_password && { password: data.pin }),
      meetingType: 'SCHEDULED',
      mode: 'VIDEO',
      members: people,
      category: 'EVENT',
      reminder: wantsReminder,
      reminderMode: wantsReminder ? ['EMAIL', 'NOTIFICATION'] : [],
      description: String(data.description || '').trim(),
      ...(isEdit && sourceId && { meetingId: sourceId }),
      ...(eventTaskId && { eventTaskId }),
    });
  };

  const removePerson = (p: InviteMember | InviteGuest) => {
    if (p.type === 'GUEST') {
      setValue(
        'inviteOthers',
        guests.filter((g) => g.email.toLowerCase() !== p.email.toLowerCase()),
      );
    } else {
      setValue(
        'members',
        members.filter((m) => memberKey(m) !== memberKey(p)),
      );
    }
  };

  const durations = SCHEDULE_DURATIONS.some((d) => d.value === duration)
    ? SCHEDULE_DURATIONS
    : [...SCHEDULE_DURATIONS, { label: `${duration} min`, value: duration }].sort((a, b) => a.value - b.value);

  const loadingPrefill = resolvedMode !== 'create' && !prefilled;

  const body = loadingPrefill ? (
    <div className="vmx-state-box is-plain" role="status">
      <span className="vmx-spinner" aria-hidden="true" />
      <span>Loading meeting…</span>
    </div>
  ) : (
    <div className="vmx-schedule-body">
      <div className="vmx-form-group">
        <label className="vmx-label" htmlFor={`${formId}-title`}>
          Meeting Topic <span className="vmx-req">*</span>
        </label>
        <input
          id={`${formId}-title`}
          className="vmx-input"
          placeholder="Enter meeting topic"
          maxLength={200}
          aria-invalid={!!errors?.name}
          data-autofocus
          {...register('name')}
        />
        <span className="vmx-field-error">{errors?.name?.message as string}</span>
      </div>

      <div className="vmx-form-row">
        <div className="vmx-form-group">
          <label className="vmx-label" htmlFor={`${formId}-country`}>
            Country (optional)
          </label>
          <select
            id={`${formId}-country`}
            className="vmx-select"
            value={country}
            onChange={(e) => {
              const iso = e.target.value;
              setValue('country', iso);
              const zonesFor: string[] =
                (countryList as any[]).find((c: any) => c?.isoCode === iso)?.timezones?.map((t: any) => t?.zoneName) ||
                [];
              if (zonesFor.length && !zonesFor.includes(timezone)) {
                setValue('timezone', zonesFor[0], { shouldValidate: true });
              }
            }}
          >
            <option value="">Narrow the timezone list</option>
            {SCHEDULE_COUNTRIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="vmx-form-group">
          <label className="vmx-label" htmlFor={`${formId}-tz`}>
            Timezone
          </label>
          <select id={`${formId}-tz`} className="vmx-select" {...register('timezone')}>
            {zoneOptions.map((z) => (
              <option key={z.value} value={z.value}>
                {z.label}
              </option>
            ))}
          </select>
          <span className="vmx-field-error">{errors?.timezone?.message as string}</span>
        </div>
      </div>

      <div className="vmx-form-row">
        <div className="vmx-form-group">
          <label className="vmx-label" htmlFor={`${formId}-date`}>
            Meeting Date <span className="vmx-req">*</span>
          </label>
          <Controller
            name="meeting_date"
            control={control}
            render={({ field }) => (
              <input
                id={`${formId}-date`}
                type="date"
                className="vmx-input"
                min={now.date || undefined}
                value={field.value || ''}
                onChange={(e) => field.onChange(e.target.value)}
                aria-invalid={!!errors?.meeting_date}
              />
            )}
          />
          <span className="vmx-field-error">{errors?.meeting_date?.message as string}</span>
        </div>
        <div className="vmx-form-group">
          <span className="vmx-label" id={`${formId}-time`}>
            Start Time <span className="vmx-req">*</span>
          </span>
          <div className="vmx-time-row" role="group" aria-labelledby={`${formId}-time`}>
            <select
              className="vmx-select"
              aria-label="Hour"
              value={hour24 ? hour12 : ''}
              onChange={(e) => setTime(Number(e.target.value), ampm)}
            >
              {!hour24 && <option value="">--</option>}
              {HOURS_12.map((h) => (
                <option key={h} value={h} disabled={hourDisabled(h)}>
                  {h}
                </option>
              ))}
            </select>
            <span className="vmx-time-sep">:</span>
            <select
              className="vmx-select"
              aria-label="Minute"
              value={minute || ''}
              onChange={(e) => setValue('minute', e.target.value, { shouldValidate: true })}
            >
              {!minute && <option value="">--</option>}
              {MINUTES.map((m) => (
                <option key={m} value={m} disabled={minuteDisabled(m)}>
                  {m}
                </option>
              ))}
            </select>
            <select
              className="vmx-select"
              aria-label="AM or PM"
              value={ampm}
              onChange={(e) => setTime(hour12, e.target.value)}
            >
              <option value="AM" disabled={isToday && now.nowHour >= 12}>
                AM
              </option>
              <option value="PM">PM</option>
            </select>
          </div>
          <span className="vmx-field-error">
            {((errors?.hour24?.message || errors?.minute?.message) as string) || ''}
          </span>
        </div>
      </div>

      <div className="vmx-form-group">
        <span className="vmx-label">Estimated Duration</span>
        <div className="vmx-duration-pills" role="radiogroup" aria-label="Estimated Duration">
          {durations.map((d) => (
            <button
              key={d.value}
              type="button"
              role="radio"
              aria-checked={duration === d.value}
              className={`vmx-duration-pill ${duration === d.value ? 'is-active' : ''}`}
              onClick={() => setDuration(d.value)}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      <div className="vmx-form-group">
        <label className="vmx-label" htmlFor={`${formId}-desc`}>
          Description (optional)
        </label>
        <textarea
          id={`${formId}-desc`}
          className="vmx-textarea"
          rows={3}
          maxLength={DESCRIPTION_MAX}
          placeholder="Agenda, dial-in notes, links..."
          {...register('description')}
        />
        <span className="vmx-char-counter">
          {String(description || '').length}/{DESCRIPTION_MAX}
        </span>
      </div>

      <div className="vmx-split-row">
        <div>
          <h4 className="vmx-split-title">Meeting Options</h4>
          <Toggle
            label="Allow join meeting before host"
            checked={!!watch('allowHost')}
            onChange={(v) => setValue('allowHost', v)}
          />
          <Toggle
            label="Email & notification reminder"
            checked={!!watch('reminder')}
            onChange={(v) => setValue('reminder', v)}
          />
          <Toggle
            label="Need Password to join meeting"
            checked={!!needPassword}
            onChange={(v) => {
              setValue('need_password', v, { shouldValidate: !v });
              if (v && !pin) setValue('pin', generatePassword());
            }}
          />
        </div>
        {canInvite && (
          <div>
            <h4 className="vmx-split-title">Invite Participants</h4>
            <ParticipantPicker
              members={members}
              guests={guests}
              onAddMember={(m) => setValue('members', [...members, m])}
              onAddGuest={(g) => setValue('inviteOthers', [...guests, g])}
              onRemove={removePerson}
            />
            <button type="button" className="vmx-link-btn" onClick={() => setBrowseOpen(true)}>
              <Users size={13} aria-hidden="true" />
              Browse directory
            </button>
          </div>
        )}
      </div>

      {needPassword && (
        <div className="vmx-form-group vmx-password-group">
          <label className="vmx-label" htmlFor={`${formId}-pin`}>
            Meeting Password
          </label>
          <div className="vmx-password-field">
            <input
              id={`${formId}-pin`}
              className="vmx-input"
              type={showPin ? 'text' : 'password'}
              autoComplete="off"
              maxLength={12}
              aria-invalid={!!errors?.pin}
              {...register('pin')}
            />
            <div className="vmx-password-actions">
              <button
                type="button"
                className="vmx-password-btn"
                aria-label={showPin ? 'Hide password' : 'Show password'}
                title={showPin ? 'Hide password' : 'Show password'}
                onClick={() => setShowPin((s) => !s)}
              >
                {showPin ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="vmx-password-btn"
                aria-label="Generate a new password"
                title="Generate a new password"
                onClick={() => setValue('pin', generatePassword(), { shouldValidate: true })}
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="vmx-password-btn"
                aria-label="Copy password"
                title="Copy password"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(pin || '');
                    handleAlert({ text: 'Password copied', type: 'success' });
                  } catch {
                    handleAlert({ text: "Couldn't copy to the clipboard.", type: 'error' });
                  }
                }}
              >
                <ClipboardCopy size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
          <span className="vmx-field-error">{errors?.pin?.message as string}</span>
        </div>
      )}
    </div>
  );

  const submitLabel = busy ? 'Saving…' : isEdit ? 'Save Changes' : 'Schedule Meeting';
  const footer = (
    <>
      <button type="button" className="vmx-btn vmx-btn-outline" onClick={close} disabled={busy}>
        Cancel
      </button>
      <button
        type="submit"
        form={formId}
        className="vmx-btn vmx-btn-primary"
        disabled={busy || loadingPrefill}
      >
        {submitLabel}
      </button>
    </>
  );

  const formEl = (
    <form id={formId} noValidate onSubmit={handleSubmit(onSubmit)} className="vmx-schedule-form">
      {body}
    </form>
  );

  const browse = browseOpen && (
    <InviteMembersModal
      modalState={browseOpen}
      setModalState={(v: any) => setBrowseOpen(typeof v === 'boolean' ? v : !!v?.inviteMembers)}
      formInstance={form}
      handleSendInvite={() => setBrowseOpen(false)}
    />
  );

  if (variant === 'modal') {
    return (
      <>
        <HubModal
          open
          onOpenChange={(open) => !open && !busy && close()}
          size="lg"
          icon={<CalendarPlus size={18} aria-hidden="true" />}
          title={isEdit ? 'Edit Meeting' : resolvedMode === 'duplicate' ? 'Duplicate Meeting' : 'Schedule New Meeting'}
          subtitle={
            isEdit ? 'Update your meeting details.' : 'Set up your meeting details and invite participants.'
          }
          footer={footer}
        >
          {formEl}
        </HubModal>
        {browse}
      </>
    );
  }

  return (
    <div className="vmx vmx-schedule-drawer">
      {formEl}
      <div className="vmx-modal-footer">{footer}</div>
      {browse}
    </div>
  );
};

/** The prototype's centred "Schedule New Meeting" / "Edit Meeting" modal. */
export const ScheduleMeetingModal = ({
  onClose,
  initialData,
  mode,
  onSuccess,
}: {
  onClose: () => void;
  initialData?: any;
  mode?: ScheduleMode;
  onSuccess?: () => void;
}) => (
  <ScheduleMeeting
    variant="modal"
    setDrawerState={(open) => !open && onClose()}
    initialData={initialData}
    mode={mode}
    onSuccess={onSuccess}
  />
);

export default ScheduleMeeting;
