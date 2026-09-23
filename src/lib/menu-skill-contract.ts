/* The one string that carries a caller's chosen skill to the switch.
 *
 * WHY THIS EXISTS — sheet row 37, and a finding that had to be withdrawn.
 *
 * The row was opened as "a caller's chosen skill is thrown away", located in
 * `fs-configuration-api`, and sized as a Go source patch. Retested on
 * 104.194.8.181 ("reliablesite") on 20 Sep 2026, that is wrong on every axis.
 * The whole chain is built and running, and it is built in Python:
 *
 *   1. This repo writes the menu key as  "<queue uuid>~<skill id>"
 *      (`src/lib/menu-target.ts`, written by the IVR key-press screen).
 *   2. `fs-configuration-manager` renders it into the menu entry verbatim —
 *      proved by rendering tenant 1789462060143's live menu through the shim
 *      on :9002, which emitted
 *        transfer:'6aaa80bb7adc6367743b2522~6aaa29eb7adc63677429ecbc XML queue'
 *   3. `/opt/fs-xml-api-1.2.5/dialplan_service.py` splits it
 *      (`split_menu_skill`, line 4620), keeps the skill only for a QUEUE
 *      (line 4668), and sets `cc_selected_skill` (line 5793).
 *   4. `/etc/freeswitch/scripts/callcenter-queue.lua` reads that variable
 *      (line 38) and sends it on as `skill=` (line 325).
 *   5. `/opt/queue-agent-service/queue_agent_service.py` reads it
 *      (line 2766) into `caller_skills` and narrows the queue's requirement
 *      rows with it (line 1452 onwards).
 *
 * So there is nothing to patch in the Go service — the queue branch of
 * `fs-configuration-api` is not even reached in production: 353 configuration
 * requests in seven days, 115 of them IVR, and **0** carrying a `CC-Queue`.
 *
 * WHAT IS ACTUALLY TRUE
 *
 * The picker logged 13,466 queue lookups since 10 Sep across 112 queues, and
 * every single one carried `"caller_skill": ""`. That number is real, and it
 * is *expected*: of 31 IVR menus saved across 83 tenant databases, exactly
 * **2** carry a `~` key at all, and nobody has pressed one in the log window.
 * The chain is unproven by a real call, not broken by a defect.
 *
 * WHAT THIS MODULE IS FOR
 *
 * That chain crosses four languages and the only thing holding it together is
 * the `~`. Nothing tested it from this side. This module is the contract, in
 * the one place a build gate can see it: what the switch will do with a stored
 * menu key, decided here, so a change to either end fails a test rather than a
 * phone call.
 *
 * Nothing here is deployed and nothing on 181 was written.
 */

/** The separator, as `src/lib/menu-target.ts` writes it and
 *  `split_menu_skill()` in dialplan_service.py parses it. */
export const MENU_SKILL_SEPARATOR = '~';

/** The one forward type the dialplan will keep a skill for. Every other type
 *  has its skill discarded at dialplan_service.py:4668 with the comment
 *  "Only a queue can act on a skill". */
export const SKILL_BEARING_FORWARD_TYPE = 'QUEUE';

export type MenuSkillParts = {
  /** The transfer destination — the queue uuid. */
  target: string;
  /** The skill id the caller's key press asks for, '' when it asks for none. */
  skill: string;
};

/**
 * Split a stored menu value exactly as the switch splits it.
 *
 * Deliberately a re-implementation rather than a re-export of
 * `splitMenuTarget`: this function's job is to say what the *dialplan* will
 * see, so it is written against dialplan_service.py:4620 and tested against
 * it. If the two ever drift, that is the defect, and a test here catches it.
 *
 *   def split_menu_skill(value):
 *       text = str(value or "").strip()
 *       if MENU_SKILL_SEPARATOR not in text:
 *           return text, ""
 *       target, skill = text.split(MENU_SKILL_SEPARATOR, 1)
 *       return target.strip(), skill.strip()
 */
export function splitAsTheSwitchDoes(value: unknown): MenuSkillParts {
  const text = String(value ?? '').trim();
  const at = text.indexOf(MENU_SKILL_SEPARATOR);
  if (at < 0) return { target: text, skill: '' };
  return {
    target: text.slice(0, at).trim(),
    skill: text.slice(at + MENU_SKILL_SEPARATOR.length).trim(),
  };
}

/** One menu key as the tenant databases store it, in `ivrs.ivr_option`. */
export type StoredMenuKey = {
  key: number | string;
  type?: string | null;
  label?: string | null;
  value?: string | null;
  /** The screen writes this alongside the joined value. It is a convenience
   *  for redisplay; the switch never reads it. */
  skill?: string | null;
  skill_label?: string | null;
};

export type MenuSkillVerdict =
  /** The key asks for a skill and the picker will be told about it. */
  | 'reaches-the-picker'
  /** The key asks for no skill. Normal, and most keys. */
  | 'no-skill-asked'
  /** A skill is stored but the switch will discard it: not a queue key. */
  | 'discarded-not-a-queue'
  /** The joined value cannot route at all — the dialplan answers not-found. */
  | 'unroutable'
  /** `skill` and the joined `value` disagree. The switch obeys `value`. */
  | 'stored-skill-ignored';

export type MenuSkillReading = {
  verdict: MenuSkillVerdict;
  /** What the dialplan will put in `cc_selected_skill`, '' when it sets none. */
  selectedSkill: string;
  /** The transfer destination the dialplan will route on. */
  target: string;
  /** One sentence, safe to show an admin. */
  why: string;
};

/**
 * What the switch will do with one stored menu key.
 *
 * The order of the checks matters and follows the live code: the dialplan
 * splits first, then discards a non-queue skill, then refuses an empty target.
 */
export function readMenuKey(row: StoredMenuKey): MenuSkillReading {
  const { target, skill } = splitAsTheSwitchDoes(row?.value);
  const type = String(row?.type ?? '').trim().toUpperCase();
  const stored = String(row?.skill ?? '').trim();

  if (!type || !target) {
    return {
      verdict: 'unroutable',
      selectedSkill: '',
      target,
      why: !target
        ? 'This key has no destination, so the call gets "not found".'
        : 'This key has no type, so the switch cannot route it.',
    };
  }

  if (skill && type !== SKILL_BEARING_FORWARD_TYPE) {
    return {
      verdict: 'discarded-not-a-queue',
      selectedSkill: '',
      target,
      why: `Only a call queue can use a skill, and this key goes to a ${type.toLowerCase()}, so the skill is ignored.`,
    };
  }

  /* The screen stores `skill` beside the joined value. The switch only ever
     reads the joined value, so a disagreement means the screen will show one
     thing and the call will do another. Caught here rather than on a call. */
  if (stored && stored !== skill) {
    return {
      verdict: 'stored-skill-ignored',
      selectedSkill: skill,
      target,
      why: 'The saved skill and the saved destination disagree; the call follows the destination.',
    };
  }

  if (!skill) {
    return {
      verdict: 'no-skill-asked',
      selectedSkill: '',
      target,
      why: 'This key does not ask for a skill, so anyone on the queue can take the call.',
    };
  }

  return {
    verdict: 'reaches-the-picker',
    selectedSkill: skill,
    target,
    why: 'The caller\'s choice is sent to the queue, which will only ring people who have that skill.',
  };
}

/**
 * The dialplan actions the switch will emit for this key, in order.
 *
 * Only the two that carry the skill are modelled — the rest of the transfer is
 * the dialplan's business. `cc_selected_skill` is set ONLY when non-empty:
 * dialplan_service.py:5794 guards the whole action on a non-blank value, so an
 * empty skill leaves the variable unset rather than set to "".
 */
export function skillActionsFor(row: StoredMenuKey): { application: string; data: string }[] {
  const reading = readMenuKey(row);
  if (!reading.selectedSkill) return [];
  return [{ application: 'set', data: `cc_selected_skill=${reading.selectedSkill}` }];
}

/**
 * The query the Lua handler will add when it asks the picker for an agent.
 * `''` when there is no skill — the Lua guards on non-empty too
 * (callcenter-queue.lua:324).
 */
export function pickerQueryFor(row: StoredMenuKey): string {
  const reading = readMenuKey(row);
  return reading.selectedSkill ? `skill=${encodeURIComponent(reading.selectedSkill)}` : '';
}

/* ------------------------------------------------------------- the census */

export type MenuCensus = {
  keys: number;
  queueKeys: number;
  keysAskingForASkill: number;
  keysWhoseSkillReachesThePicker: number;
  /** Keys where a skill is stored and will NOT arrive. The actionable list. */
  broken: { key: string; verdict: MenuSkillVerdict; why: string }[];
};

/**
 * Read a whole menu the way an auditor would: how many keys ask for a skill,
 * and how many of those will actually arrive at the picker.
 *
 * This is the function to run against `ivrs.ivr_option` when someone wants to
 * know why the picker log shows `"caller_skill": ""` — it separates "no menu
 * asks for one" (which is what 181 shows today) from "a menu asks and it is
 * being dropped" (which would be a defect).
 */
export function censusMenu(rows: StoredMenuKey[] | null | undefined): MenuCensus {
  const list = Array.isArray(rows) ? rows : [];
  const readings = list.map((row) => ({ row, reading: readMenuKey(row) }));
  return {
    keys: list.length,
    queueKeys: list.filter(
      (row) => String(row?.type ?? '').trim().toUpperCase() === SKILL_BEARING_FORWARD_TYPE,
    ).length,
    keysAskingForASkill: readings.filter(
      ({ row }) =>
        Boolean(splitAsTheSwitchDoes(row?.value).skill) || Boolean(String(row?.skill ?? '').trim()),
    ).length,
    keysWhoseSkillReachesThePicker: readings.filter(
      ({ reading }) => reading.verdict === 'reaches-the-picker',
    ).length,
    broken: readings
      .filter(
        ({ row, reading }) =>
          (Boolean(splitAsTheSwitchDoes(row?.value).skill) ||
            Boolean(String(row?.skill ?? '').trim())) &&
          reading.verdict !== 'reaches-the-picker',
      )
      .map(({ row, reading }) => ({
        key: String(row?.key ?? ''),
        verdict: reading.verdict,
        why: reading.why,
      })),
  };
}
