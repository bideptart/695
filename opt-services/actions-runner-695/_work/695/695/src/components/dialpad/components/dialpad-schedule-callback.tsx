import DatePicker from 'react-datepicker';
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import 'react-datepicker/dist/react-datepicker.css';

import { handleAlert } from '@/lib/utils';
import {
  CALLBACK_OWNER_CHOICES,
  timeInZone,
  type CallbackOwner,
  type CallbackZone,
} from '@/lib/campaign-callback';

/**
 * Booking the next call with this customer.
 *
 * Three things were missing and all three cost somebody a call:
 *
 *   - the ZONE. The picker takes a time in the browser's clock and the task it
 *     created fell back to a hard-coded Asia/Kolkata when the agent's settings
 *     said nothing, so an agent in one place could book a reminder timed for
 *     another. The campaign's own zone is shown beside the picked time - shown,
 *     not guessed: when nothing knows a zone, the panel says whose clock it is
 *     using.
 *   - WHOSE callback it is. Everything went back into the common pool, so the
 *     agent who gave their word was not the one who kept it.
 *   - and, on the wrap-up side, the date was optional at all (see
 *     src/lib/campaign-callback.ts).
 *
 * It stays inside the ended screen's panel; no new dialog.
 */

type DialpadScheduleCallbackProps = {
  onSave: (selectedDateTime: Date, owner: CallbackOwner) => void;
  isLoading?: boolean;
  /** The zone the time should be read in, and where that zone came from. */
  zone?: CallbackZone;
  /** Shown above the picker when an outcome is waiting on this booking. */
  requiredNote?: string;
  /** Close the editor without creating a callback. */
  onCancel?: () => void;
};

const DialpadScheduleCallback = ({
  onSave,
  isLoading,
  zone,
  requiredNote,
  onCancel,
}: DialpadScheduleCallbackProps) => {
  const [selectedDateTime, setSelectedDateTime] = useState<Date | null>(() => {
    const now = new Date();
    // Default to the next 15-minute block to avoid being in the past immediately
    const ms = 1000 * 60 * 15;
    return new Date(Math.ceil(now.getTime() / ms) * ms);
  });
  const [owner, setOwner] = useState<CallbackOwner>('ME');

  const filterPassedTime = (time: Date) => {
    const currentDate = new Date();
    const selectedDate = selectedDateTime || new Date();

    if (selectedDate.toDateString() === currentDate.toDateString()) {
      return time.getTime() > currentDate.getTime();
    }
    return true;
  };

  /* The same instant written in the campaign's zone. Only worth saying when
     that zone is not the one the picker is already showing. */
  const browserZone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();
  const zoneName = zone?.zone || browserZone;
  const zoneWords = zoneName ? timeInZone(selectedDateTime, zoneName) : '';
  const showZoneLine = Boolean(zoneWords && zoneName && zoneName !== browserZone);

  return (
    <div className="rounded-xl border border-[#d4e1f6] bg-ucass-active-bg p-2.5 sm:p-3">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5a7396] sm:text-xs">
        Schedule Callback
      </p>

      {requiredNote ? (
        <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-900">
          {requiredNote}
        </p>
      ) : null}

      <div className="w-full relative">
        <DatePicker
          selected={selectedDateTime}
          onChange={(date) => {
            setSelectedDateTime(date);
          }}
          showTimeSelect
          minDate={new Date()}
          filterTime={filterPassedTime}
          dateFormat="yyyy-MM-dd HH:mm"
          className="border border-gray-300 focus:border-primary focus:ring-0 focus:outline-none shadow-secondary/5 disabled:bg-gray-300 disabled:text-slate-500 disabled:border-gray-200 disabled:shadow-none text-gray-700 placeholder:text-gray-700 bg-white shadow-sm text-sm hover:border-primary rounded-xl w-full px-3 min-h-10 custom-className"
        />
      </div>

      {/* Which clock this time is in. The picker is always the agent's own; the
          line below says what that is in the campaign's zone when they differ,
          so a 17:30 booking is never a surprise to the customer. */}
      <p className="mt-1.5 text-[11px] leading-snug text-[#5f7392]">
        {browserZone ? `Your time (${browserZone}).` : 'Your own clock.'}
        {showZoneLine
          ? ` That is ${zoneWords} in the campaign's timezone (${zoneName}).`
          : zone?.source === 'campaign' && zoneName
            ? ` Same as the campaign's timezone (${zoneName}).`
            : ''}
      </p>

      <fieldset className="mt-2.5">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5a7396]">
          Who calls back
        </legend>
        <div className="mt-1 flex flex-col gap-1">
          {CALLBACK_OWNER_CHOICES.map((choice) => (
            <label
              key={choice.value}
              htmlFor={`callback-owner-${choice.value}`}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                owner === choice.value
                  ? 'border-[#9fc3ff] bg-[#eef5ff]'
                  : 'border-[#dce7f7] bg-white hover:border-[#c9dcf8]'
              }`}
            >
              <input
                id={`callback-owner-${choice.value}`}
                type="radio"
                name="dialpad-callback-owner"
                value={choice.value}
                checked={owner === choice.value}
                onChange={() => setOwner(choice.value)}
                className="mt-0.5 h-3.5 w-3.5 accent-ucass-active"
              />
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-[#243a59]">{choice.label}</span>
                <span className="block text-[11px] leading-snug text-[#5f7392]">{choice.help}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-2 flex gap-2">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={isLoading}
            className="inline-flex flex-1 items-center justify-center rounded-xl border border-[#d4e1f6] bg-white px-3 py-2 text-xs font-semibold text-[#5a7396] transition hover:bg-[#f7fbff] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
          >
            Cancel
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => {
            if (!selectedDateTime) return;
            if (selectedDateTime < new Date()) {
              handleAlert({ text: 'Past time cannot be scheduled', type: 'error' });
              return;
            }
            onSave(selectedDateTime, owner);
          }}
          disabled={!selectedDateTime || isLoading}
          className="inline-flex flex-1 items-center justify-center rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-white transition hover:bg-primary disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : (
            'Save'
          )}
        </button>
      </div>
    </div>
  );
};

export default DialpadScheduleCallback;
