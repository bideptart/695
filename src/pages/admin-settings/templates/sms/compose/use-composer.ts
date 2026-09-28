import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import parsePhoneNumber, { isValidPhoneNumber, type CountryCode } from 'libphonenumber-js';

import { DEFAULT_COUNTRY, findCountry } from '@/lib/broadcasting/countries';
import { clampSmsText, computeSmsMetrics, MAX_SMS_PARTS } from '@/lib/broadcasting/sms-segments';
import {
  estimateCostCents,
  fetchContactGroups,
  fetchSenderIds,
  fetchSmsTemplates,
  fetchWalletBalanceCents,
  searchContacts,
} from '@/mock/broadcasting/sms-api';
import type {
  SmsBroadcastTemplate,
  SmsContactGroup,
  SmsSenderId,
} from '@/mock/broadcasting/sms';

export type SmsMode = 'dlt' | 'quick';

export interface RecipientChip {
  id: string;
  /** E.164 where we could resolve it, otherwise whatever was typed. */
  phone: string;
  name: string | null;
}

export interface SelectedGroup {
  /** Same shape as SmsContactGroup['id'] — contact-api returns Mongo `_id`
   *  strings and only the mocks use numbers. It is stringified downstream
   *  (index.tsx's contact_group_id), so narrowing it here would corrupt a
   *  real id rather than convert it. */
  id: string | number;
  name: string;
  count: number;
}

export interface ToSuggestion {
  id: string;
  type: 'group' | 'contact';
  label: string;
  meta: string;
  group?: SmsContactGroup;
  contact?: { id: number; name: string; phone: string };
}

export const REPEAT_OPTIONS = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export const TIMEZONES = [
  { value: 'Asia/Kolkata', label: '(GMT+05:30) India Standard Time' },
  { value: 'UTC', label: '(GMT+00:00) UTC' },
  { value: 'Asia/Dubai', label: '(GMT+04:00) Gulf Standard Time' },
  { value: 'Europe/London', label: '(GMT+00:00) London' },
  { value: 'America/New_York', label: '(GMT-05:00) New York' },
  { value: 'America/Los_Angeles', label: '(GMT-08:00) Los Angeles' },
  { value: 'Asia/Singapore', label: '(GMT+08:00) Singapore' },
  { value: 'Australia/Sydney', label: '(GMT+11:00) Sydney' },
];

const pad = (value: number) => String(value).padStart(2, '0');

/** One minute ahead, so a freshly opened schedule is always in the future. */
const defaultScheduleAt = () => {
  const at = new Date(Date.now() + 60_000);
  return {
    date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  };
};

export const useSmsComposer = () => {
  const [mode, setMode] = useState<SmsMode>('dlt');

  const [toInput, setToInput] = useState('');
  const [toError, setToError] = useState('');
  const [chips, setChips] = useState<RecipientChip[]>([]);
  const [group, setGroup] = useState<SelectedGroup | null>(null);
  const [chipsExpanded, setChipsExpanded] = useState(true);
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY);
  const [suggestions, setSuggestions] = useState<ToSuggestion[]>([]);

  const [senderId, setSenderId] = useState<number | ''>('');
  const [message, setMessage] = useState('');
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [templateLocked, setTemplateLocked] = useState(false);

  const initialSchedule = useMemo(defaultScheduleAt, []);
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(initialSchedule.date);
  const [scheduleTime, setScheduleTime] = useState(initialSchedule.time);
  const [scheduleTimezone, setScheduleTimezone] = useState('Asia/Kolkata');
  const [scheduleRepeat, setScheduleRepeat] = useState('none');

  const [senders, setSenders] = useState<SmsSenderId[]>([]);
  const [templates, setTemplates] = useState<SmsBroadcastTemplate[]>([]);
  const [groups, setGroups] = useState<SmsContactGroup[]>([]);
  const [walletCents, setWalletCents] = useState(0);
  const [costCents, setCostCents] = useState(0);

  const chipSeq = useRef(0);

  useEffect(() => {
    let live = true;
    /* Load independently — a contact-api / templates failure must not blank the From list. */
    const load = async () => {
      const [sendersResult, templatesResult, groupsResult, walletResult] = await Promise.allSettled([
        fetchSenderIds(),
        fetchSmsTemplates(),
        fetchContactGroups(),
        fetchWalletBalanceCents(),
      ]);
      if (!live) return;
      if (sendersResult.status === 'fulfilled') setSenders(sendersResult.value);
      if (templatesResult.status === 'fulfilled') setTemplates(templatesResult.value);
      if (groupsResult.status === 'fulfilled') setGroups(groupsResult.value);
      if (walletResult.status === 'fulfilled') setWalletCents(walletResult.value);
    };
    void load();
    return () => {
      live = false;
    };
  }, []);

  /* ------------------------------------------------------------- recipients */

  const addChip = useCallback((phone: string, name: string | null = null) => {
    const trimmed = phone.trim();
    if (!trimmed) return;
    chipSeq.current += 1;
    setChips((prev) => {
      if (prev.some((c) => c.phone === trimmed)) return prev;
      return [...prev, { id: `chip_${chipSeq.current}`, phone: trimmed, name }];
    });
  }, []);

  /** Expand picker profiles into chips (shared modal — Contacts/Groups/Import). */
  const addProfiles = useCallback(
    (
      profiles: {
        phone?: string;
        first_name?: string;
        last_name?: string;
      }[],
    ) => {
      setGroup(null);
      setChips((prev) => {
        const byPhone = new Map(prev.map((c) => [c.phone, c]));
        profiles.forEach((p) => {
          const phone = (p.phone || '').trim();
          if (!phone) return;
          const name = `${p.first_name || ''} ${p.last_name || ''}`.trim() || null;
          const existing = byPhone.get(phone);
          if (existing) {
            byPhone.set(phone, {
              ...existing,
              name: name || existing.name,
            });
          } else {
            chipSeq.current += 1;
            byPhone.set(phone, { id: `chip_${chipSeq.current}`, phone, name });
          }
        });
        return Array.from(byPhone.values());
      });
      setChipsExpanded(true);
    },
    [],
  );

  const removeChip = useCallback((id: string) => {
    setChips((prev) => prev.filter((chip) => chip.id !== id));
  }, []);

  const clearGroup = useCallback(() => setGroup(null), []);

  const isValidRecipient = useCallback(
    (value: string) =>
      value.startsWith('+') ? isValidPhoneNumber(value) : isValidPhoneNumber(value, country),
    [country],
  );

  /* A number typed without "+" belongs to the country in the picker. Parsing
     rather than concatenating handles trunk prefixes — "09820011223" in India
     is +919820011223, not +9109820011223. */
  const normalizeToken = useCallback(
    (value: string) => {
      if (value.startsWith('+')) return value;
      const parsed = parsePhoneNumber(value, country);
      return parsed ? parsed.number : `${findCountry(country)?.dialCode ?? ''}${value}`;
    },
    [country],
  );

  const commitToInput = useCallback(() => {
    const value = toInput.trim();
    if (!value) return;
    if (!isValidRecipient(value)) {
      setToError(`"${value}" is not a valid phone number.`);
      return;
    }
    setToError('');
    setToInput('');
    setSuggestions([]);
    addChip(normalizeToken(value));
  }, [toInput, isValidRecipient, normalizeToken, addChip]);

  const pasteRecipients = useCallback(
    (text: string) => {
      const tokens = text
        .split(/[,;\n\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      let invalid = 0;
      tokens.forEach((token) => {
        if (!isValidRecipient(token)) {
          invalid += 1;
          return;
        }
        addChip(normalizeToken(token));
      });
      setToError(
        invalid ? `Skipped ${invalid} invalid phone number${invalid === 1 ? '' : 's'}.` : '',
      );
    },
    [isValidRecipient, normalizeToken, addChip],
  );

  /* Debounced so a fast typist issues one lookup, not one per keystroke. */
  useEffect(() => {
    setToError('');
    const q = toInput.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      const [contacts, matchedGroups] = await Promise.all([
        searchContacts(q),
        Promise.resolve(groups.filter((g) => g.name.toLowerCase().includes(q.toLowerCase()))),
      ]);
      setSuggestions([
        ...matchedGroups.slice(0, 3).map((g) => ({
          id: `g_${g.id}`,
          type: 'group' as const,
          label: g.name,
          meta: `${g.contact_count.toLocaleString()} contacts`,
          group: g,
        })),
        ...contacts.slice(0, 5).map((c) => ({
          id: `c_${c.id}`,
          type: 'contact' as const,
          label: c.name,
          meta: c.phone,
          contact: c,
        })),
      ]);
    }, 300);
    return () => clearTimeout(timer);
  }, [toInput, groups]);

  const applySuggestion = useCallback(
    (suggestion: ToSuggestion) => {
      setSuggestions([]);
      setToInput('');
      if (suggestion.type === 'group' && suggestion.group) {
        setGroup({
          id: suggestion.group.id,
          name: suggestion.group.name,
          count: suggestion.group.contact_count,
        });
      } else if (suggestion.contact) {
        addChip(suggestion.contact.phone, suggestion.contact.name);
      }
      setChipsExpanded(true);
    },
    [addChip],
  );

  /* ---------------------------------------------------------------- message */

  const metrics = useMemo(() => computeSmsMetrics(message), [message]);
  const limitReached = metrics.atLimit || metrics.overLimit;

  /* DLT bodies come from an approved template and are never free-typed, so the
     ceiling only binds in Quick mode. */
  useEffect(() => {
    if (mode !== 'quick') return;
    const clamped = clampSmsText(message);
    if (clamped !== message) setMessage(clamped);
  }, [message, mode]);

  /* Switching mode invalidates the template: the two modes draw from disjoint
     pools (a DLT template has a registered id, a Quick one does not). */
  useEffect(() => {
    setTemplateId(null);
    setTemplateLocked(false);
    setMessage('');
  }, [mode]);

  const applyTemplate = useCallback((template: SmsBroadcastTemplate) => {
    setTemplateId(template.id);
    setMessage(template.message);
    setTemplateLocked(Boolean(template.dlt_template_id));
  }, []);

  const availableTemplates = useMemo(
    () =>
      templates.filter((t) => {
        const isDlt = Boolean(t.dlt_template_id);
        if (mode === 'dlt' ? !isDlt : isDlt) return false;
        /* Quick templates auto-approve; DLT ones need admin approval first. */
        return (t.status || 'approved') === 'approved';
      }),
    [templates, mode],
  );

  const approvedSenders = useMemo(
    () => senders.filter((s) => s.status === 'approved'),
    [senders],
  );

  /* ------------------------------------------------------------------- cost */

  const recipientCount = (group?.count ?? 0) + chips.length;

  useEffect(() => {
    if (!recipientCount) {
      setCostCents(0);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      estimateCostCents({ recipientCount, partsPerRecipient: metrics.parts }).then((cents) => {
        if (live) setCostCents(cents);
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [recipientCount, metrics.parts]);

  /* ------------------------------------------------------------- validation */

  const validate = useCallback((): string | null => {
    if (!group && !chips.length) return 'Add at least one recipient before sending.';
    if (mode === 'dlt' && !senderId) return 'Select an approved sender ID before sending.';
    if (!message.trim())
      return mode === 'dlt'
        ? 'Select a template before sending.'
        : 'Write a message before sending.';
    if (limitReached) return `A message cannot exceed ${MAX_SMS_PARTS} parts.`;
    return null;
  }, [group, chips.length, mode, senderId, message, limitReached]);

  const openSchedule = useCallback(() => {
    const next = defaultScheduleAt();
    setScheduleDate(next.date);
    setScheduleTime(next.time);
    setIsScheduling(true);
  }, []);

  const reset = useCallback(() => {
    setChips([]);
    setGroup(null);
    setToInput('');
    setToError('');
    setSuggestions([]);
    setChipsExpanded(true);
    setTemplateId(null);
    setTemplateLocked(false);
    setMessage('');
    setSenderId('');
    setIsScheduling(false);
    setScheduleTimezone('Asia/Kolkata');
    setScheduleRepeat('none');
    const next = defaultScheduleAt();
    setScheduleDate(next.date);
    setScheduleTime(next.time);
  }, []);

  return {
    mode,
    setMode,
    toInput,
    setToInput,
    toError,
    chips,
    group,
    chipsExpanded,
    setChipsExpanded,
    country,
    setCountry,
    suggestions,
    setSuggestions,
    addChip,
    addProfiles,
    removeChip,
    clearGroup,
    commitToInput,
    pasteRecipients,
    applySuggestion,
    senderId,
    setSenderId,
    approvedSenders,
    message,
    setMessage,
    metrics,
    limitReached,
    templateId,
    templateLocked,
    applyTemplate,
    availableTemplates,
    groups,
    recipientCount,
    costCents,
    walletCents,
    isScheduling,
    openSchedule,
    closeSchedule: () => setIsScheduling(false),
    scheduleDate,
    setScheduleDate,
    scheduleTime,
    setScheduleTime,
    scheduleTimezone,
    setScheduleTimezone,
    scheduleRepeat,
    setScheduleRepeat,
    validate,
    reset,
  };
};
