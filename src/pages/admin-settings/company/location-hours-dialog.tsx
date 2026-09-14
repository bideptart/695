import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  DAY_LABELS,
  MAX_PERIODS_PER_DAY,
  checkWeeklyHours,
  readWeeklyHours,
  type HoursPeriod,
} from '@/lib/location-hours';
import {
  blockToDays,
  daysToBlock,
  defaultSiteHours,
  type DayEdit,
  type OperationalHoursBlock,
} from '@/lib/site-hours';

/* Opening hours for one location (audit row 9.2).
 *
 * The same model the company hours and every line's hours use — a weekly
 * timetable with one or more opening times a day, or "any hour" — kept on the
 * location's own clock. No closed-hours action here: what happens to a call
 * outside these hours is decided by the number, queue or menu that took it,
 * exactly as for the company hours. Holidays are company-wide (Company ›
 * Holidays) and are not repeated per location. */

interface LocationHoursDialogProps {
  open: boolean;
  siteName: string;
  timezone?: string;
  block: OperationalHoursBlock | null;
  saving?: boolean;
  onSave: (block: OperationalHoursBlock | null) => void;
  onClose: () => void;
}

const LocationHoursDialog = ({ open, siteName, timezone, block, saving, onSave, onClose }: LocationHoursDialogProps) => {
  const [alwaysOpen, setAlwaysOpen] = useState(false);
  const [days, setDays] = useState<DayEdit[]>([]);

  useEffect(() => {
    if (!open) return;
    const base = block || defaultSiteHours(timezone);
    setAlwaysOpen(base.type === '24_hours');
    setDays(blockToDays(base.type === '24_hours' ? { ...base, type: 'weekly', value: base.value || defaultSiteHours(timezone).value } : base));
  }, [open, block, timezone]);

  const draft = useMemo(() => daysToBlock(days, block, alwaysOpen, timezone), [days, block, alwaysOpen, timezone]);
  const problems = useMemo(() => checkWeeklyHours(readWeeklyHours(draft)), [draft]);
  const blocking = problems.filter((p) => p.blocking);

  const setDay = (index: number, patch: Partial<DayEdit>) =>
    setDays((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));

  const setPeriod = (index: number, pIndex: number, patch: Partial<HoursPeriod>) =>
    setDays((prev) =>
      prev.map((d, i) =>
        i === index ? { ...d, periods: d.periods.map((p, j) => (j === pIndex ? { ...p, ...patch } : p)) } : d,
      ),
    );

  const addPeriod = (index: number) =>
    setDays((prev) =>
      prev.map((d, i) => {
        if (i !== index || d.periods.length >= MAX_PERIODS_PER_DAY) return d;
        const last = d.periods[d.periods.length - 1];
        const h = Math.min(Number((last?.end || '12:00').slice(0, 2)) + 1, 22);
        const pad = (n: number) => `${n}`.padStart(2, '0');
        return { ...d, periods: [...d.periods, { start: `${pad(h)}:00`, end: `${pad(Math.min(h + 2, 23))}:59` }] };
      }),
    );

  const removePeriod = (index: number, pIndex: number) =>
    setDays((prev) => prev.map((d, i) => (i === index ? { ...d, periods: d.periods.filter((_, j) => j !== pIndex) } : d)));

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>Opening hours · {siteName}</DialogTitle>
        <p className="text-sm text-muted-foreground">
          Judged on this location&rsquo;s own clock{timezone ? ` (${timezone})` : ''}. A call to a
          number at this location outside these hours goes where that number, queue or menu sends
          closed-hours calls. Company holidays still apply.
        </p>

        <label className="flex items-center gap-2 text-sm">
          <Switch checked={alwaysOpen} onCheckedChange={(checked) => setAlwaysOpen(!!checked)} />
          <span>Takes calls at any hour</span>
        </label>

        {!alwaysOpen ? (
          <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto pr-1">
            {days.map((d, index) => (
              <div key={d.day} className="flex flex-col gap-2 rounded-lg bg-muted/40 p-2">
                <div className="flex items-center justify-between">
                  <Label className="capitalize">{DAY_LABELS[d.day]}</Label>
                  <Switch
                    checked={d.open}
                    onCheckedChange={(checked) =>
                      setDay(index, { open: !!checked, periods: checked ? (d.periods.length ? d.periods : [{ start: '09:00', end: '17:00' }]) : [] })
                    }
                  />
                </div>
                {d.open
                  ? d.periods.map((p, pIndex) => (
                      <div key={pIndex} className="flex items-center gap-2">
                        <Input type="time" value={p.start} onChange={(e) => setPeriod(index, pIndex, { start: e.target.value })} aria-label={`${d.day} opens ${pIndex + 1}`} />
                        <Input type="time" value={p.end} onChange={(e) => setPeriod(index, pIndex, { end: e.target.value })} aria-label={`${d.day} closes ${pIndex + 1}`} />
                        {d.periods.length > 1 ? (
                          <button type="button" className="text-xs text-gray-600 underline underline-offset-2" onClick={() => removePeriod(index, pIndex)}>
                            Remove
                          </button>
                        ) : null}
                      </div>
                    ))
                  : null}
                {d.open && d.periods.length < MAX_PERIODS_PER_DAY ? (
                  <button type="button" className="self-start text-xs font-medium text-primary hover:underline" onClick={() => addPeriod(index)}>
                    + Add another opening time (for a break)
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {problems.length ? (
          <ul className="text-xs text-red-600">
            {problems.map((p) => (
              <li key={p.field}>{p.message}</li>
            ))}
          </ul>
        ) : null}

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" onClick={() => onSave(null)} disabled={saving || !block}>
            Use company hours instead
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={() => onSave(draft)} disabled={saving || blocking.length > 0}>
              {saving ? 'Saving…' : 'Save hours'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default LocationHoursDialog;
