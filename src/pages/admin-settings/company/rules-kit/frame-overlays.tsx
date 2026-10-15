/* The two overlays the Company Rules header opens: "Review changes" (what is
 * unsaved, before and after) and "Unsaved changes" (asked before leaving a tab
 * that holds edits). Radix dialogs, so focus is trapped and Escape closes. */

import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  ChevronRight,
  ExternalLink,
  List,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';

import { CrPill } from './index';
import type { SaveUnit } from './save-registry';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const ReviewDrawer = ({
  open,
  onOpenChange,
  units,
  onGo,
  onSave,
  onDiscard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  units: SaveUnit[];
  /** Scroll to a setting (a `data-setting` id) and close the drawer. */
  onGo: (anchor?: string) => void;
  onSave: () => void;
  onDiscard: () => void;
}) => {
  const groups = units
    .filter((u) => u.dirty)
    .map((u) => ({ unit: u, changes: u.changes?.() ?? [] }));
  const total = groups.reduce((n, g) => n + (g.changes.length || 1), 0);
  const withErrors = groups.filter((g) => g.unit.invalid || g.unit.blockedReason).length;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[99] bg-[#0f172a73]" />
        <DialogPrimitive.Content className="mcm-dialog cr-drawer" aria-describedby="cr-review-desc">
          <header className="cr-ov-head">
            <div>
              <DialogPrimitive.Title className="cr-ov-title">Review changes</DialogPrimitive.Title>
              <p className="cr-ov-desc" id="cr-review-desc">
                Compared with the last saved settings. Nothing is applied until you save.
              </p>
            </div>
            <DialogPrimitive.Close className="cr-btn ghost sq" aria-label="Close">
              <X size={16} aria-hidden />
            </DialogPrimitive.Close>
          </header>
          <div className="cr-ov-body">
            <div className="cr-rv">
              <div className="cr-rv-sum">
                <CrPill tone="info" icon={<List aria-hidden />}>
                  {plural(groups.length, 'part')}
                </CrPill>
                <CrPill icon={<Pencil aria-hidden />}>{plural(total, 'change')}</CrPill>
                {withErrors ? (
                  <CrPill tone="danger" icon={<AlertTriangle aria-hidden />}>
                    {plural(withErrors, 'part')} to fix
                  </CrPill>
                ) : (
                  <CrPill tone="ok">Ready to save</CrPill>
                )}
              </div>
              {groups.map(({ unit, changes }) => (
                <section className="cr-rv-g" key={unit.id}>
                  <header className="cr-rv-gh">
                    <div className="cr-rv-gt">
                      <h3>{unit.label}</h3>
                      <small>
                        {unit.invalid || unit.blockedReason
                          ? unit.invalid || unit.blockedReason
                          : changes.length
                            ? plural(changes.length, 'change')
                            : 'Edited'}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="cr-btn ghost sm"
                      onClick={() => onGo(unit.anchor)}
                    >
                      <ExternalLink size={14} aria-hidden />
                      <span>Open</span>
                    </button>
                  </header>
                  {changes.length ? (
                    <ul className="cr-rv-list">
                      {changes.map((c, i) => (
                        <li key={`${c.label}-${i}`}>
                          <button
                            type="button"
                            className="cr-rv-row"
                            onClick={() => onGo(c.anchor ?? unit.anchor)}
                          >
                            <div className="cr-rv-l">{c.label}</div>
                            <div className="cr-rv-d">
                              <div className="cr-rv-side">
                                <small>Before</small>
                                <span className="cr-rv-chip">{c.from}</span>
                              </div>
                              <ChevronRight size={14} aria-hidden className="text-[var(--ink-4)]" />
                              <div className="cr-rv-side after">
                                <small>After</small>
                                <span className="cr-rv-chip">{c.to}</span>
                              </div>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ))}
            </div>
          </div>
          <footer className="cr-ov-foot split">
            <button type="button" className="cr-btn ghost" onClick={onDiscard}>
              <RotateCcw size={15} aria-hidden />
              <span>Discard all</span>
            </button>
            <button type="button" className="cr-btn primary" onClick={onSave}>
              Save settings
            </button>
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

/** Asked before leaving a tab with edits: keep editing, throw them away, or save. */
export const UnsavedDialog = ({
  open,
  summary,
  saving,
  onContinue,
  onDiscard,
  onSave,
}: {
  open: boolean;
  summary: string;
  saving?: boolean;
  onContinue: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) => (
  <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onContinue()}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-[99] bg-[#0f172a73]" />
      <DialogPrimitive.Content
        className="mcm-dialog fixed top-1/2 left-1/2 z-[100] w-[440px] max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[10px] bg-[var(--surface)] shadow-[var(--shadow-lg)]"
        aria-describedby="cr-unsaved-desc"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <header className="cr-ov-head">
          <DialogPrimitive.Title className="cr-ov-title">Unsaved changes</DialogPrimitive.Title>
        </header>
        <div className="cr-ov-body">
          <div className="cr-confirm">
            <div className="cr-confirm-i" aria-hidden>
              <AlertTriangle size={20} />
            </div>
            <div className="cr-confirm-t" id="cr-unsaved-desc">
              You have changes that haven't been saved.
              {summary ? <div className="cr-confirm-s">{summary}</div> : null}
            </div>
          </div>
        </div>
        <footer className="cr-ov-foot">
          <button type="button" className="cr-btn" onClick={onContinue} disabled={saving}>
            Continue editing
          </button>
          <button type="button" className="cr-btn ghost" onClick={onDiscard} disabled={saving}>
            Discard changes
          </button>
          <button type="button" className="cr-btn primary" onClick={onSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </footer>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
);
