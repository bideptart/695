/* The prototype's permission editor: an area list on the left with progress
 * rings, a toolbar, one card per area with section switches and tick boxes,
 * and a summary on the right on wide screens.
 *
 * The switches are the company's real plan tree (see ../role-areas.ts) and a
 * change is written back by path, exactly as the old tree editor wrote it.
 * The only dependency is the one the old editor had: a section's `view`
 * comes first. Ticking anything turns its `view` on; turning `view` off asks
 * first and lists what goes with it.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BarChart3,
  BookUser,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  Hash,
  History,
  Inbox,
  Info,
  KeyRound,
  Megaphone,
  MessageSquare,
  MessageSquareText,
  Phone,
  Plug,
  Search,
  Shield,
  Sparkles,
  Users,
  Video,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  AREA_GROUPS,
  LEVEL_LABEL,
  areaCounts,
  areaLeaves,
  areasInUse,
  isNeeded,
  onSet,
  raiseFor,
  removalFor,
  writeMany,
  type AreaModel,
  type PermArea,
  type PermSection,
  type Tree,
} from '../role-areas';
import { LevelTag, PrlModal, menuFor } from '../roles-shared';

const AREA_ICONS: Record<string, LucideIcon> = {
  phone: Phone,
  chat: MessageSquare,
  video: Video,
  msgs: MessageSquareText,
  inbox: Inbox,
  contacts: BookUser,
  campaign: Megaphone,
  workday: Clock,
  monitor: Eye,
  ai: Sparkles,
  reports: BarChart3,
  company: Building2,
  rules: Shield,
  people: Users,
  roles: KeyRound,
  numbers: Hash,
  phonesys: Workflow,
  integ: Plug,
  billing: CreditCard,
  other: History,
};

export const AreaIcon = ({ id }: { id: string }) => {
  const Icon = AREA_ICONS[id] || Info;
  return <Icon aria-hidden="true" />;
};

interface Cascade {
  title: string;
  /** Everything that goes off, the asked-for leaf included. */
  paths: string[];
  /** The ones the person did not ask for. */
  extra: string[];
}

export interface BoardSummary {
  /** "Behaves as" — the stored word the role is checked as. */
  gate: string;
  reach?: string;
  holders?: number;
  isOwner?: boolean;
}

export const SummaryPanel = ({
  model,
  tree,
  summary,
}: {
  model: AreaModel;
  tree: Tree;
  summary: BoardSummary;
}) => {
  const set = useMemo(() => onSet(model, tree), [model, tree]);
  const on = set.size;
  const total = model.leaves.length;
  const areas = areasInUse(model, set);
  const menu = useMemo(() => menuFor(tree, Boolean(summary.isOwner)), [tree, summary.isOwner]);
  const shown = menu.rail.filter((item) => item.on);
  return (
    <aside className="prl-sumpanel" aria-label="Summary of this role">
      <div className="prl-sumpanel-in">
        <div className="prl-sp-h">Summary</div>
        <div className="prl-sp-big">
          <b>{on}</b>
          <span>of {total} switches on</span>
        </div>
        <span className="pk-meter prl-wide">
          <i style={{ width: `${total ? (on / total) * 100 : 0}%` }} />
        </span>
        <div className="prl-sp-r">
          <span>Areas in use</span>
          <b>
            {areas} of {model.areas.length}
          </b>
        </div>
        {summary.gate ? (
          <div className="prl-sp-r">
            <span title="Every role carries one of the stored words underneath. The server still checks that word on some routes, so a custom role behaves like its parent there.">
              Behaves as
            </span>
            <b className="prl-mono">{summary.gate}</b>
          </div>
        ) : null}
        {summary.reach ? (
          <div className="prl-sp-r">
            <span>Reach</span>
            <b>{summary.reach}</b>
          </div>
        ) : null}
        {typeof summary.holders === 'number' ? (
          <div className="prl-sp-r">
            <span>People holding it</span>
            <b>{summary.holders}</b>
          </div>
        ) : null}
        <div className="prl-sp-m">
          <div className="prl-sp-h">Menu they will see</div>
          <div className="prl-sp-mh">Side menu</div>
          {shown.length ? (
            shown.map((item) => (
              <span key={item.name} className="prl-mchip">
                <Check aria-hidden="true" />
                {item.name}
              </span>
            ))
          ) : (
            <span className="prl-sp-none">Nothing yet</span>
          )}
          <div className="prl-sp-mh">Admin Hub</div>
          <span className={menu.admin ? 'prl-mchip' : 'prl-sp-none'}>
            {menu.admin ? <Check aria-hidden="true" /> : null}
            {menu.admin ? 'Admin link shown' : 'Not shown'}
          </span>
          <p className="prl-sp-foot">Worked out with the same checks the app’s menu makes.</p>
        </div>
      </div>
    </aside>
  );
};

export const PermissionBoard = ({
  model,
  tree,
  onChange,
  readOnly = false,
  top,
  bottom,
  summary,
  emptyHint,
}: {
  model: AreaModel;
  tree: Tree;
  onChange: (next: Tree) => void;
  readOnly?: boolean;
  /** Above the toolbar, e.g. the Role setup card. */
  top?: ReactNode;
  /** Below the areas, e.g. the wizard's Back / Continue. */
  bottom?: ReactNode;
  summary: BoardSummary;
  emptyHint?: ReactNode;
}) => {
  const set = useMemo(() => onSet(model, tree), [model, tree]);
  const firstOn = model.areas.find((area) => areaLeaves(area).some((l) => set.has(l.path)))?.id;
  const [q, setQ] = useState('');
  const [onlyOn, setOnlyOn] = useState(false);
  const [detailAll, setDetailAll] = useState(false);
  const [detail, setDetail] = useState<string>(firstOn || model.areas[0]?.id || '');
  const [open, setOpen] = useState<Set<string>>(new Set(firstOn ? [firstOn] : []));
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState('');
  const [cascade, setCascade] = useState<Cascade | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!model.areas.some((a) => a.id === detail) && model.areas[0]) setDetail(model.areas[0].id);
  }, [model, detail]);

  useEffect(() => {
    if (!flash.size) return undefined;
    const t = window.setTimeout(() => setFlash(new Set()), 1700);
    return () => window.clearTimeout(t);
  }, [flash]);

  const needle = q.trim().toLowerCase();
  const DM = !needle && !detailAll && !onlyOn;

  /* With every area open, the list follows the scroll: the area whose card is
     nearest the top of the screen is the current one. */
  useEffect(() => {
    if (DM) return undefined;
    const main = mainRef.current;
    const root = main?.closest('.pk-scroll') as HTMLElement | null;
    if (!main || !root || typeof IntersectionObserver === 'undefined') return undefined;
    const seen = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = entry.target.id.replace('prl-area-', '');
          if (entry.isIntersecting) seen.set(id, entry.boundingClientRect.top);
          else seen.delete(id);
        });
        const top = [...seen.entries()].sort((a, b) => a[1] - b[1])[0];
        if (top) setDetail(top[0]);
      },
      { root, rootMargin: '-90px 0px -55% 0px', threshold: 0 },
    );
    main.querySelectorAll('section[id^="prl-area-"]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [DM, open, needle, onlyOn, model]);

  const apply = (changes: [string, boolean][]) => {
    if (readOnly || !changes.length) return;
    onChange(writeMany(tree, changes));
  };

  const announce = (paths: string[], verb: string) => {
    if (!paths.length) return;
    const names = paths.map((p) => model.byPath.get(p)?.label || p);
    setSaid(`${verb}: ${names.join(', ')}`);
    setFlash(new Set(paths));
  };

  const turnOn = (paths: string[]) => {
    const adds: string[] = [];
    paths.forEach((path) => {
      raiseFor(model, set, path).forEach((p) => {
        if (!adds.includes(p)) adds.push(p);
      });
    });
    apply(adds.map((p) => [p, true]));
    announce(
      adds.filter((p) => !paths.includes(p)),
      'Also turned on so this works',
    );
  };

  const turnOff = (paths: string[], title: string, own: string[] = paths) => {
    const all: string[] = [];
    paths.forEach((path) =>
      removalFor(model, set, path).forEach((p) => {
        if ((set.has(p) || paths.includes(p)) && !all.includes(p)) all.push(p);
      }),
    );
    const extra = all.filter((p) => !own.includes(p) && set.has(p));
    if (extra.length) {
      setCascade({ title, paths: all, extra });
      return;
    }
    apply(all.map((p) => [p, false]));
  };

  const toggleLeaf = (path: string, value: boolean) => {
    if (value) turnOn([path]);
    else {
      const leaf = model.byPath.get(path);
      turnOff([path], `Turning off “${leaf?.label || path}”`);
    }
  };

  const sectionOn = (section: PermSection) => {
    if (section.viewPath) turnOn([section.viewPath]);
    else turnOn(section.leaves.map((l) => l.path));
  };

  const sectionOff = (section: PermSection) => {
    const own = section.leaves.map((l) => l.path);
    turnOff(
      own.filter((p) => set.has(p)),
      `Turning off “${section.label}”`,
      own,
    );
  };

  const selectAll = (section: PermSection, value: boolean) => {
    if (value) turnOn(section.leaves.map((l) => l.path));
    else apply(section.leaves.filter((l) => l.path !== section.viewPath).map((l) => [l.path, false]));
  };

  const jump = (id: string) => {
    setOpen((cur) => new Set(cur).add(id));
    setDetail(id);
    setQ('');
    setOnlyOn(false);
    window.requestAnimationFrame(() => {
      document.getElementById(`prl-area-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const sectionHit = (area: PermArea, section: PermSection) => {
    if (!needle) return true;
    if (`${area.label} ${area.desc}`.toLowerCase().includes(needle)) return true;
    if (section.label.toLowerCase().includes(needle)) return true;
    return section.leaves.some(
      (leaf) => leaf.label.toLowerCase().includes(needle) || leaf.path.toLowerCase().includes(needle),
    );
  };

  let shown = 0;
  const cards = model.areas.map((area, ix) => {
    const cnt = areaCounts(area, set);
    if (DM && area.id !== detail) return null;
    if (onlyOn && !cnt.on) return null;
    const sections = area.sections.filter(
      (section) => sectionHit(area, section) && (!onlyOn || section.leaves.some((l) => set.has(l.path))),
    );
    if (!sections.length) return null;
    shown += 1;
    const isOpen = DM || open.has(area.id) || Boolean(needle);
    const prev = model.areas[ix - 1];
    const next = model.areas[ix + 1];
    const toggleOpen = () =>
      setOpen((cur) => {
        const nextSet = new Set(cur);
        if (nextSet.has(area.id)) nextSet.delete(area.id);
        else nextSet.add(area.id);
        return nextSet;
      });
    return (
      <section
        key={area.id}
        id={`prl-area-${area.id}`}
        className={`prl-mod${DM ? ' detail' : ''}${isOpen ? ' open' : ''}${needle ? ' hit' : ''}`}
        aria-label={area.label}
      >
        <div className="prl-mh">
          {DM ? (
            <div className="prl-mh-main">
              <span className="prl-mi">
                <AreaIcon id={area.id} />
              </span>
              <div className="prl-mt">
                <h4>{area.label}</h4>
                <div className="prl-d">{area.desc}</div>
              </div>
            </div>
          ) : (
            <button type="button" className="prl-mh-main" aria-expanded={isOpen} onClick={toggleOpen}>
              <span className="prl-mi">
                <AreaIcon id={area.id} />
              </span>
              <span className="prl-mt">
                <h4>{area.label}</h4>
                <span className="prl-d">{area.desc}</span>
              </span>
            </button>
          )}
          <div className="prl-rt">
            {cnt.on ? <LevelTag lv={cnt.lv} label={LEVEL_LABEL[cnt.lv]} /> : null}
            <span className="pk-num prl-cnt">
              {cnt.on}/{cnt.tot}
            </span>
            <span className="pk-meter">
              <i style={{ width: `${cnt.tot ? (cnt.on / cnt.tot) * 100 : 0}%` }} />
            </span>
            {readOnly ? null : (
              <span className="prl-qa">
                <button
                  type="button"
                  className="prl-ql"
                  aria-disabled={cnt.on === cnt.tot || undefined}
                  title="Turn on everything in this area"
                  aria-label={`Turn on everything in ${area.label}`}
                  onClick={() => cnt.on !== cnt.tot && turnOn(areaLeaves(area).map((l) => l.path))}
                >
                  All
                </button>
                <button
                  type="button"
                  className="prl-ql"
                  aria-disabled={!cnt.on || undefined}
                  title="Turn everything in this area off"
                  aria-label={`Turn everything in ${area.label} off`}
                  onClick={() => cnt.on && apply(areaLeaves(area).map((l) => [l.path, false]))}
                >
                  None
                </button>
              </span>
            )}
            {DM ? null : (
              <button type="button" className="prl-chev" aria-label={isOpen ? `Close ${area.label}` : `Open ${area.label}`} onClick={toggleOpen}>
                <ChevronRight aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {isOpen ? (
          <div className="prl-mb">
            {sections.map((section) => {
              const leavesOn = section.leaves.filter((l) => set.has(l.path)).length;
              const son = leavesOn > 0;
              /* As in the prototype: a section's permissions appear once its
                 switch is on (or while a search is looking inside it). */
              const showChips = son || (Boolean(needle) && !readOnly);
              const allOn = leavesOn === section.leaves.length;
              return (
                <div key={section.id} className={`prl-sm${son ? ' on' : ''}`}>
                  <div className="prl-smh">
                    <button
                      type="button"
                      role="switch"
                      className="prl-sw"
                      aria-checked={son}
                      aria-label={`${area.label} › ${section.label}`}
                      aria-disabled={readOnly || undefined}
                      onClick={() => {
                        if (readOnly) return;
                        if (son) sectionOff(section);
                        else sectionOn(section);
                      }}
                    />
                    <div className="prl-smt">
                      <span className="prl-nm">{section.label}</span>
                      <span className="prl-ds" title="Where this is stored in the plan tree">
                        {section.id}
                      </span>
                    </div>
                    <span className="pk-num prl-smc">
                      {leavesOn}/{section.leaves.length}
                    </span>
                  </div>
                  {showChips ? (
                    <div className="prl-acts2">
                      {!readOnly && section.leaves.length > 1 ? (
                        <label className="prl-pc selall">
                          <input
                            type="checkbox"
                            checked={allOn}
                            ref={(el) => {
                              if (el) el.indeterminate = leavesOn > 0 && !allOn;
                            }}
                            onChange={(e) => selectAll(section, e.target.checked)}
                            aria-label={`Select all in ${section.label}`}
                          />
                          Select all
                        </label>
                      ) : null}
                      {section.leaves.map((leaf) => {
                        const on = set.has(leaf.path);
                        const needed = isNeeded(model, set, leaf.path);
                        const hit =
                          Boolean(needle) &&
                          (leaf.label.toLowerCase().includes(needle) || leaf.path.toLowerCase().includes(needle));
                        return readOnly ? (
                            <span
                              key={leaf.path}
                              className={`prl-pc ro${on ? ' on' : ''}`}
                              title={`Stored as ${leaf.path}${leaf.inPlan ? '' : ' — your plan has this off'}`}
                            >
                              <span className={`prl-box${on ? ' on' : ''}`} aria-hidden="true">
                                {on ? <Check /> : null}
                              </span>
                              {leaf.label}
                              <span className="sr-only">{on ? ' (on)' : ' (off)'}</span>
                              {!leaf.inPlan ? <span className="prl-x plan">not in plan</span> : null}
                            </span>
                          ) : (
                            <label
                              key={leaf.path}
                              className={`prl-pc${on ? ' on' : ''}${needed ? ' base' : ''}${flash.has(leaf.path) ? ' flash' : ''}${hit ? ' hitpc' : ''}`}
                              title={`Stored as ${leaf.path}${leaf.inPlan ? '' : ' — your plan has this off'}`}
                            >
                              <input type="checkbox" checked={on} onChange={(e) => toggleLeaf(leaf.path, e.target.checked)} />
                              {leaf.label}
                              {needed ? <span className="prl-x req">needed</span> : null}
                              {!leaf.inPlan ? <span className="prl-x plan">not in plan</span> : null}
                            </label>
                          );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {DM ? (
              <div className="prl-pn">
                {prev ? (
                  <button type="button" className="pk-btn" onClick={() => jump(prev.id)}>
                    <ChevronLeft aria-hidden="true" />
                    {prev.label}
                  </button>
                ) : (
                  <span />
                )}
                {next ? (
                  <button type="button" className="pk-btn" onClick={() => jump(next.id)}>
                    {next.label}
                    <ChevronRight aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    );
  });

  return (
    <div className="prl-ed">
      <nav className="prl-mnav" aria-label="Areas">
        <div className="prl-mnav-in">
          {AREA_GROUPS.map(([group, label]) => {
            const areas = model.areas.filter((a) => a.group === group);
            if (!areas.length) return null;
            return (
              <div key={group} className="prl-mnav-g">
                <div className="prl-g">{label}</div>
                {areas.map((area) => {
                  const cnt = areaCounts(area, set);
                  const pct = cnt.tot ? Math.round((cnt.on / cnt.tot) * 100) : 0;
                  /* One current area, in either view: the one shown, or in "Open
                     all" the one scrolled to. Marking every open area made the
                     whole list blue. */
                  const current = detail === area.id;
                  return (
                    <button
                      key={area.id}
                      type="button"
                      className={`${current ? 'on' : ''}${cnt.on ? ' has' : ''}`.trim() || undefined}
                      aria-current={current ? 'true' : undefined}
                      onClick={() => jump(area.id)}
                    >
                      <span
                        className={`prl-ring${pct === 100 ? ' full' : ''}`}
                        style={{ ['--p' as string]: pct } as CSSProperties}
                        aria-hidden="true"
                      />
                      <span className="prl-mnav-l">{area.label}</span>
                      <span className="prl-c">
                        {cnt.on}/{cnt.tot}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </nav>

      <div className="prl-edmain" ref={mainRef}>
        {top}
        <div className="prl-etb">
          <label className="pk-sbox">
            <Search aria-hidden="true" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search permissions — e.g. delete, barge"
              aria-label="Find a permission"
            />
            {q ? (
              <button type="button" className="prl-clear" aria-label="Clear search" onClick={() => setQ('')}>
                <X aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <button
            type="button"
            className="pk-btn sm"
            onClick={() => {
              setOpen(new Set(model.areas.map((a) => a.id)));
              setDetailAll(true);
            }}
          >
            Open all
          </button>
          <button
            type="button"
            className="pk-btn sm"
            onClick={() => {
              setOpen(new Set());
              setDetailAll(false);
            }}
          >
            Close all
          </button>
          <button type="button" className="pk-btn sm" aria-pressed={onlyOn} onClick={() => setOnlyOn((v) => !v)}>
            Only what is on
          </button>
          <span className="prl-sp" />
          <div className="prl-legend">
            <span>
              <span className="prl-x req">needed</span>kept on while its section is on
            </span>
            <span>
              <span className="prl-x plan">not in plan</span>your plan has it off
            </span>
          </div>
        </div>
        <p className="prl-said" aria-live="polite">
          {said}
        </p>
        {!set.size && !readOnly ? (
          <div className="pk-note info" role="note">
            <Info aria-hidden="true" />
            <div>{emptyHint || <><b>Nothing is on yet.</b> Turn on areas below.</>}</div>
          </div>
        ) : null}
        {cards}
        {!shown ? (
          <div className="pk-card prl-noresult">
            {needle ? `No permission matches “${q}”.` : 'Nothing is switched on here.'}
          </div>
        ) : null}
        {bottom}
      </div>

      <SummaryPanel model={model} tree={tree} summary={summary} />

      <PrlModal
        open={Boolean(cascade)}
        onClose={() => setCascade(null)}
        title={
          cascade
            ? `${cascade.title} affects ${cascade.extra.length} other ${cascade.extra.length === 1 ? 'permission' : 'permissions'}`
            : ''
        }
        testId="cascade-modal"
        footer={
          <>
            <button type="button" className="pk-btn" onClick={() => setCascade(null)}>
              Keep everything on
            </button>
            <button
              type="button"
              className="pk-btn dangerfill"
              onClick={() => {
                if (cascade) apply(cascade.paths.map((p) => [p, false]));
                setCascade(null);
              }}
            >
              Turn them off too
            </button>
          </>
        }
      >
        <p className="prl-p">These are on, and they need what you are turning off. To keep the role working they go off too:</p>
        {cascade
          ? groupBySection(model, cascade.extra).map(([label, leaves]) => (
              <div key={label}>
                <div className="prl-diffh">{label}</div>
                <div className="prl-diffbox warn">
                  {leaves.map((leaf) => (
                    <div key={leaf} className="prl-dl">
                      <span>{model.byPath.get(leaf)?.label || leaf}</span>
                      <span className="prl-minus">On → Off</span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          : null}
      </PrlModal>
    </div>
  );
};

const groupBySection = (model: AreaModel, paths: string[]): [string, string[]][] => {
  const map = new Map<string, string[]>();
  paths.forEach((path) => {
    const section = model.sectionOf.get(path);
    const area = model.areaOf.get(path);
    const label = `${area?.label || ''} › ${section?.label || ''}`;
    map.set(label, [...(map.get(label) || []), path]);
  });
  return [...map.entries()];
};

export default PermissionBoard;
