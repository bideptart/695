/* One Save button for the whole Company Rules area.
 *
 * Every section used to end in its own Save button — Phone rules alone had
 * three — and nothing told the admin a tab held edits they had not saved. The
 * owner's prototype (12 Oct 2026) moves saving into the page header: one
 * "Save settings", one "Discard", a line saying what is unsaved, and a prompt
 * before leaving a tab with edits in it.
 *
 * The sections keep their own forms, loads and save requests — nothing a save
 * sends has changed. Each part of a section that saves on its own registers a
 * *unit* here: whether it is dirty, how to save it, how to put it back. The
 * header saves the dirty units one after another, so a unit that asks a
 * question first (Phone rules asks who a change applies to) still gets to.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/** One row of the review drawer: a setting, before and after. */
export interface UnitChange {
  label: string;
  from: string;
  to: string;
  /** The `data-setting` id the row's "Go to setting" scrolls to. */
  anchor?: string;
}

export interface SaveUnit {
  /** Unique on the page. */
  id: string;
  /** What the unit is, in the admin's words — "Opening hours", "Voicemail". */
  label: string;
  dirty: boolean;
  /** True while this unit's own request is running. */
  saving?: boolean;
  /**
   * Why this unit may not save at all (its load failed, it is still loading).
   * Shown instead of saving; the edits stay where they are.
   */
  blockedReason?: string | null;
  /** A validation message. Saving stops here and the unit is scrolled to. */
  invalid?: string | null;
  /**
   * Sends the unit's save. Resolves true when it went through, false when it
   * was refused, cancelled by the admin, or failed — the header then stops.
   */
  save: () => Promise<boolean>;
  /** Puts the unit back to what was last loaded. */
  discard: () => void;
  /** Optional before/after rows for the review drawer. */
  changes?: () => UnitChange[];
  /** The `data-setting` id of the block that holds this unit. */
  anchor?: string;
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface Registry {
  units: SaveUnit[];
  register: (id: string, unit: SaveUnit) => void;
  unregister: (id: string) => void;
  status: SaveStatus;
  savedAt: number | null;
  saveAll: () => Promise<boolean>;
  discardAll: () => void;
  /** Where a failed or invalid unit lives, so the page can scroll to it. */
  problem: { unit: SaveUnit; message: string } | null;
  clearProblem: () => void;
}

const RegistryContext = createContext<Registry | null>(null);

export const CompanySaveProvider = ({ children }: { children: ReactNode }) => {
  const units = useRef(new Map<string, SaveUnit>());
  /* Bumped whenever a unit's visible state changes, so the header re-reads. */
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [problem, setProblem] = useState<Registry['problem']>(null);

  const register = useCallback((id: string, unit: SaveUnit) => {
    const prev = units.current.get(id);
    units.current.set(id, unit);
    if (
      !prev ||
      prev.dirty !== unit.dirty ||
      prev.saving !== unit.saving ||
      prev.blockedReason !== unit.blockedReason ||
      prev.invalid !== unit.invalid ||
      prev.label !== unit.label
    ) {
      setVersion((v) => v + 1);
    }
  }, []);

  const unregister = useCallback((id: string) => {
    if (units.current.delete(id)) setVersion((v) => v + 1);
  }, []);

  const list = useMemo(() => Array.from(units.current.values()), [version]);

  /* Any edit after a save takes the "Saved" line back down. */
  const anyDirty = list.some((u) => u.dirty);
  useEffect(() => {
    if (anyDirty && (status === 'saved' || status === 'error')) setStatus('idle');
  }, [anyDirty, status]);

  const saveAll = useCallback(async () => {
    const dirty = Array.from(units.current.values()).filter((u) => u.dirty);
    if (!dirty.length) return true;
    for (const unit of dirty) {
      if (unit.blockedReason) {
        setProblem({ unit, message: unit.blockedReason });
        setStatus('error');
        return false;
      }
      if (unit.invalid) {
        setProblem({ unit, message: unit.invalid });
        setStatus('error');
        return false;
      }
    }
    setProblem(null);
    setStatus('saving');
    for (const unit of dirty) {
      /* Read the unit again: an earlier save may have refreshed it. */
      const live = units.current.get(unit.id) ?? unit;
      if (!live.dirty) continue;
      let ok = false;
      try {
        ok = await live.save();
      } catch {
        ok = false;
      }
      if (!ok) {
        setStatus('error');
        return false;
      }
    }
    setStatus('saved');
    setSavedAt(Date.now());
    return true;
  }, []);

  const discardAll = useCallback(() => {
    Array.from(units.current.values())
      .filter((u) => u.dirty)
      .forEach((u) => u.discard());
    setProblem(null);
    setStatus('idle');
  }, []);

  /* "Saved successfully" settles back to the quiet line after a while. */
  useEffect(() => {
    if (status !== 'saved') return;
    const t = window.setTimeout(() => setStatus('idle'), 5000);
    return () => window.clearTimeout(t);
  }, [status]);

  const value = useMemo<Registry>(
    () => ({
      units: list,
      register,
      unregister,
      status,
      savedAt,
      saveAll,
      discardAll,
      problem,
      clearProblem: () => setProblem(null),
    }),
    [list, register, unregister, status, savedAt, saveAll, discardAll, problem],
  );

  return <RegistryContext.Provider value={value}>{children}</RegistryContext.Provider>;
};

/** The header's view of the registry. */
export const useCompanySave = () => {
  const ctx = useContext(RegistryContext);
  if (!ctx) throw new Error('useCompanySave needs CompanySaveProvider');
  return ctx;
};

/**
 * Registers one save unit for as long as the calling component is mounted.
 *
 * Call it on every render with the unit's current state; the latest `save` and
 * `discard` are always the ones the header calls, so they may close over fresh
 * form values. Outside the Company Rules frame (a section rendered somewhere
 * else) it does nothing, and the caller should show its own Save button —
 * `useInSaveFrame()` says which.
 */
export const useSaveUnit = (unit: SaveUnit) => {
  const ctx = useContext(RegistryContext);
  const register = ctx?.register;
  const unregister = ctx?.unregister;
  const { id } = unit;

  useEffect(() => {
    register?.(id, unit);
  });

  useEffect(
    () => () => {
      unregister?.(id);
    },
    [id, unregister],
  );
};

/** True inside the Company Rules frame, where the header owns saving. */
export const useInSaveFrame = () => useContext(RegistryContext) !== null;

/**
 * Compares two values the way a form round-trips them: key order, `undefined`
 * versus a missing key, and numbers typed as strings do not count as edits.
 */
export const sameValue = (a: unknown, b: unknown): boolean => {
  const norm = (v: unknown): unknown => {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v)) return v.map(norm);
    if (typeof v === 'object') {
      const out: Record<string, unknown> = {};
      Object.keys(v as object)
        .sort()
        .forEach((k) => {
          const n = norm((v as Record<string, unknown>)[k]);
          if (n !== null) out[k] = n;
        });
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};
