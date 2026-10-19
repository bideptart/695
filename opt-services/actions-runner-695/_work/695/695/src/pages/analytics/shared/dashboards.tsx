import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { handleAlert } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID, PRODUCTS, type Reach } from '../nav';
import { EmptyState, PageHead, Panel } from '../kit/ui';
import { useMe } from '../data/phone-data';
import { DASH_RANGES, RANGE_LABELS, SECTION_TEXT, WIDGET_BY_ID, WIDGETS, useDashData, type WidgetDef } from '../dashboards/widgets';
import { defaultsFor } from '../dashboards/defaults';
import { useBoards, type Block } from '../dashboards/use-boards';
import { newId, type Dashboard, type DashSection, type WidgetSize } from './analytics-store';
import '../dash.css';

/**
 * Dashboards: a person's own boards of report widgets, one set per product.
 *
 * Boards are saved on the person's account (see analytics-store.ts). Until they
 * save one, they see the ready-made boards for their access. A widget whose
 * page the person cannot open stays on the board as a locked tile that says
 * why, so a board built by one role is never silently emptied for another.
 */

const SIZE_TEXT: Record<WidgetSize, string> = { s: 'S', m: 'M', l: 'L' };
const SIZES: WidgetSize[] = ['s', 'm', 'l'];

/* Whose figures a board shows: the role's scope, in the prototype's words. */
const SCOPE_WORDS: Record<Reach, string> = {
  company: 'Everyone in the company',
  location: 'Your offices',
  group: 'Your groups',
  self: 'Only your own figures',
};

const DashboardsPage = () => {
  const { productOn, reach } = useAnalyticsAccess();
  const boards = useBoards();
  const { store, blockOf } = boards;
  const me = useMe();
  const [params, setParams] = useSearchParams();
  /* What this session has saved or is working on; the account is the source on arrival. */
  const [local, setLocal] = useState<Dashboard[] | null>(null);
  const [draft, setDraft] = useState<Dashboard | null>(null);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const sections = (['phone', 'cc', 'captain', 'wfm'] as DashSection[]).filter((s) => productOn(s));
  const head = <PageHead title="Dashboards" sub="Dashboards are grouped by the same sections as the menu. Each one holds widgets from its own section only, and every widget opens its report." />;

  if (!sections.length)
    return (
      <div className="ab-page">
        {head}
        <EmptyState title="No dashboards for your plan" icon="grid">
          Your company’s plan does not include a product with dashboards.
        </EmptyState>
      </div>
    );

  if (store.loading)
    return (
      <div className="ab-page">
        {head}
        <p className="ab-muted">Loading your dashboards</p>
      </div>
    );

  const list: Dashboard[] = local ?? boards.list;
  const saved = local !== null || boards.saved;
  const sectionParam = params.get('section') as DashSection | null;
  const section: DashSection = sectionParam && sections.includes(sectionParam) ? sectionParam : sections[0];
  const S0 = SECTION_TEXT[section];
  const inSection = list.filter((d) => d.section === section);
  const stored = inSection.find((d) => d.id === params.get('d')) || inSection[0];
  const editing = Boolean(draft && stored && draft.id === stored.id);
  const current = editing ? draft! : stored;
  const templates = defaultsFor(reach, section).map((d) => ({
    ...d,
    widgets: d.widgets.filter((x) => WIDGET_BY_ID[x.id] && !blockOf(WIDGET_BY_ID[x.id])),
  }));

  const go = (next: { section?: DashSection; d?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.section) p.set('section', next.section);
    if (next.d === null) p.delete('d');
    else if (next.d) p.set('d', next.d);
    setParams(p, { replace: true });
    setDraft(null);
    setAdding(false);
    setCreating(false);
  };

  const persist = async (next: Dashboard[], done?: string) => {
    setBusy(true);
    try {
      await store.saveDashboards(next);
      setLocal(next);
      if (done) handleAlert({ text: done, type: 'success' });
      return true;
    } catch (error: any) {
      handleAlert({ text: error?.message || 'Your dashboards could not be saved. Nothing was changed.', type: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const replace = (d: Dashboard) => list.map((x) => (x.id === d.id ? d : x));

  const finishEdit = async () => {
    if (!draft) return;
    if (await persist(replace(draft), 'Dashboard saved.')) setDraft(null);
  };

  const setRange = async (range: Dashboard['range']) => {
    if (!current) return;
    if (editing) setDraft({ ...draft!, range });
    else await persist(replace({ ...current, range }));
  };

  const removeDashboard = async () => {
    if (!current || !window.confirm(`Delete “${current.name}”? This cannot be undone.`)) return;
    if (await persist(list.filter((d) => d.id !== current.id), 'Dashboard deleted.')) go({ d: null });
  };

  const create = async (name: string, templateId: string) => {
    const template = [...templates, ...list.filter((d) => d.section === section)].find((d) => d.id === templateId);
    const widgets = (template?.widgets || []).filter((x) => WIDGET_BY_ID[x.id] && !blockOf(WIDGET_BY_ID[x.id])).map((x) => ({ ...x }));
    const made: Dashboard = { id: newId('dash'), name: name.trim() || 'My dashboard', section, range: template?.range || 'today', widgets };
    if (await persist([...list, made])) {
      go({ d: made.id });
      setDraft(made);
    }
  };

  const move = (i: number, by: number) => {
    if (!draft) return;
    const ws = [...draft.widgets];
    const j = i + by;
    if (j < 0 || j >= ws.length) return;
    [ws[i], ws[j]] = [ws[j], ws[i]];
    setDraft({ ...draft, widgets: ws });
  };
  const resize = (i: number, size: WidgetSize) =>
    draft && setDraft({ ...draft, widgets: draft.widgets.map((x, k) => (k === i ? { ...x, size } : x)) });
  const drop = (i: number) => draft && setDraft({ ...draft, widgets: draft.widgets.filter((_, k) => k !== i) });
  const add = (def: WidgetDef) => {
    if (!draft) return;
    setDraft({ ...draft, widgets: [...draft.widgets, { id: def.id, size: def.size }] });
    setAdding(false);
  };

  const known = current ? current.widgets.filter((x) => WIDGET_BY_ID[x.id]) : [];
  const hidden = known.filter((x) => blockOf(WIDGET_BY_ID[x.id])).length;

  return (
    <div className="ab-page">
      {head}

      <div className="ab-d-secs" role="tablist" aria-label="Section">
        {sections.map((s) => {
          const p = PRODUCTS.find((x) => x.key === s)!;
          return (
            <button key={s} type="button" role="tab" aria-selected={s === section} disabled={editing} onClick={() => go({ section: s, d: null })}>
              <span className={`ab-d-si ${p.key}`}>
                <Ic n={p.icon} size={16} />
              </span>
              <span>
                <b>{p.label}</b>
                <small>{SECTION_TEXT[s].desc(reach)}</small>
              </span>
            </button>
          );
        })}
      </div>

      <div className="ab-d-tabs" role="tablist" aria-label={`${S0.label} dashboards`}>
        {inSection.map((d) => (
          <button key={d.id} type="button" role="tab" aria-selected={current?.id === d.id} disabled={editing && current?.id !== d.id} onClick={() => go({ d: d.id })}>
            <Ic n="user" size={12} />
            {d.name}
          </button>
        ))}
        <button type="button" className="ab-d-new" disabled={editing} onClick={() => { setCreating(true); setAdding(false); }}>
          <Ic n="plus" size={13} />
          New {S0.label} dashboard
        </button>
      </div>

      {creating ? (
        <NewDashboard
          section={section}
          templates={[...templates, ...inSection.filter((d) => !d.id.startsWith('default-'))]}
          busy={busy}
          onCancel={() => setCreating(false)}
          onCreate={create}
        />
      ) : null}

      {!current ? (
        <EmptyState title={`No ${S0.label} dashboards yet`} icon="grid">
          {S0.desc(reach)} Use New {S0.label} dashboard to build one from a template.
        </EmptyState>
      ) : (
        <>
          <section className="ab-d-bar">
            <div className="ab-d-bt">
              {editing ? (
                <input
                  className="ab-d-name"
                  aria-label="Dashboard name"
                  value={draft!.name}
                  maxLength={60}
                  onChange={(e) => setDraft({ ...draft!, name: e.target.value })}
                />
              ) : (
                <h2>{current.name}</h2>
              )}
              <small className="ab-d-meta">
                <Ic n={reach === 'self' ? 'user' : 'users'} size={12} />
                {SCOPE_WORDS[reach]}
                {' · '}
                {saved ? `made by ${me.name || 'you'}` : `ready-made for ${me.name || 'you'}`}
                {' · '}
                {known.length} {S0.label} {known.length === 1 ? 'widget' : 'widgets'}
                {hidden ? ` · ${hidden} hidden for you` : ''}
              </small>
            </div>
            <div className="ab-d-bc">
              <label className="ab-fld">
                <span>Date</span>
                <select value={current.range} onChange={(e) => setRange(e.target.value as Dashboard['range'])} disabled={busy}>
                  {DASH_RANGES.map((r) => (
                    <option key={r} value={r}>{RANGE_LABELS[r]}</option>
                  ))}
                </select>
              </label>
              {editing ? (
                <>
                  <button type="button" className="ab-btn" onClick={() => setAdding((v) => !v)}><Ic n="plus" size={13} />Add widget</button>
                  <button type="button" className="ab-btn ghost" disabled={busy} onClick={() => { setDraft(null); setAdding(false); }}>Cancel</button>
                  <button type="button" className="ab-btn pri" disabled={busy} onClick={finishEdit}><Ic n="check" size={13} />{busy ? 'Saving' : 'Done'}</button>
                </>
              ) : (
                <>
                  <button type="button" className="ab-btn" onClick={() => setDraft({ ...current, widgets: current.widgets.map((x) => ({ ...x })) })}>
                    <Ic n="sliders" size={13} />
                    Edit
                  </button>
                  <button type="button" className="ab-btn ghost" aria-label="Delete dashboard" title="Delete this dashboard" disabled={busy} onClick={removeDashboard}><Ic n="trash" size={13} /></button>
                </>
              )}
            </div>
          </section>

          {editing && adding ? <Picker section={section} taken={draft!.widgets.map((x) => x.id)} blockOf={blockOf} onPick={add} /> : null}
          {editing ? (
            <div className="ab-d-editnote">
              <Ic n="sliders" size={14} />
              Editing. Move widgets with ← →, change width with S / M / L, remove with the bin, or add {S0.label} widgets. Choose Done to save.
            </div>
          ) : null}
          {hidden && !editing ? (
            <p className="ab-small ab-muted ab-d-hidnote">
              <Ic n="shield" size={12} />
              Widgets you cannot see stay on the board as locked tiles, so you know they exist. Ask your admin if you need them.
            </p>
          ) : null}

          <Board
            dash={current}
            editing={editing}
            sectionLabel={S0.label}
            blockOf={blockOf}
            move={move}
            resize={resize}
            drop={drop}
            onAdd={() => setAdding(true)}
          />
        </>
      )}
    </div>
  );
};

/* Loads the data for one board and lays its tiles out. */
const Board = ({
  dash, editing, sectionLabel, blockOf, move, resize, drop, onAdd,
}: {
  dash: Dashboard;
  editing: boolean;
  sectionLabel: string;
  blockOf: (w: WidgetDef) => Block;
  move: (i: number, by: number) => void;
  resize: (i: number, s: WidgetSize) => void;
  drop: (i: number) => void;
  onAdd: () => void;
}) => {
  /* Only the widgets this person may see are fetched for. */
  const open = useMemo(
    () => new Set(dash.widgets.filter((x) => WIDGET_BY_ID[x.id] && !blockOf(WIDGET_BY_ID[x.id])).map((x) => x.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dash.widgets.map((x) => x.id).join(',')],
  );
  const data = useDashData(dash.range, (id) => open.has(id));
  const known = dash.widgets.filter((x) => WIDGET_BY_ID[x.id]);
  if (!known.length && !editing)
    return (
      <EmptyState title="This dashboard is empty" icon="grid">
        Choose Edit, then Add widget.
      </EmptyState>
    );
  return (
    <div className={`ab-d-grid ${editing ? 'editing' : ''}`}>
      {dash.widgets.map((it, i) => {
        const def = WIDGET_BY_ID[it.id];
        if (!def) return null;
        const block = blockOf(def);
        const page = ITEM_BY_ID[def.item];
        const kind = def.chipFor ? def.chipFor(data) : def.chip;
        const chip = kind === 'live' ? 'Live' : kind === 'today' ? 'Today' : RANGE_LABELS[dash.range];
        return (
          <article key={`${it.id}-${i}`} className={`ab-d-w s-${it.size} ${block ? 'locked' : ''} ${editing ? 'editing' : ''}`} data-widget={it.id}>
            <header>
              <span className="ab-d-wt">{def.name}</span>
              {block ? null : <span className={`ab-d-chip ${kind === 'live' ? 'live' : ''}`}>{kind === 'live' ? <i /> : null}{chip}</span>}
              {!editing && !block && page ? (
                <Link to={page.path} className="ab-d-open" aria-label={`Open ${page.label}`} title={`Open ${page.label}`}><Ic n="chev" size={12} /></Link>
              ) : null}
            </header>
            <div className="ab-d-wb">
              {block ? (
                <div className="ab-d-lock">
                  <Ic n="shield" size={16} />
                  <div><b>{block.title}</b><span>{block.why}</span></div>
                </div>
              ) : (
                def.render(data)
              )}
            </div>
            {editing ? (
              <footer className="ab-d-ctl" role="group" aria-label={`Arrange ${def.name}`}>
                <button type="button" className="ab-btn ghost sm" aria-label="Move left" disabled={i === 0} onClick={() => move(i, -1)}>←</button>
                <button type="button" className="ab-btn ghost sm" aria-label="Move right" disabled={i === dash.widgets.length - 1} onClick={() => move(i, 1)}>→</button>
                {SIZES.map((s) => (
                  <button key={s} type="button" className={`ab-btn ghost sm ${it.size === s ? 'on' : ''}`} aria-pressed={it.size === s} onClick={() => resize(i, s)}>{SIZE_TEXT[s]}</button>
                ))}
                <button type="button" className="ab-btn ghost sm ab-d-rm" aria-label={`Remove ${def.name}`} onClick={() => drop(i)}><Ic n="trash" size={12} /></button>
              </footer>
            ) : null}
          </article>
        );
      })}
      {editing ? (
        <button type="button" className="ab-d-w s-s ab-d-add" onClick={onAdd}>
          <Ic n="plus" size={18} />
          <span>Add {sectionLabel} widget</span>
        </button>
      ) : null}
    </div>
  );
};

const SIZE_WORD: Record<WidgetSize, string> = { s: 'Small', m: 'Medium', l: 'Large' };

const Picker = ({
  section, taken, blockOf, onPick,
}: {
  section: DashSection;
  taken: string[];
  blockOf: (w: WidgetDef) => Block;
  onPick: (w: WidgetDef) => void;
}) => {
  const options = WIDGETS.filter((w) => w.section === section && !taken.includes(w.id));
  return (
    <Panel title={`Add a ${SECTION_TEXT[section].label} widget`}>
      <p className="ab-small ab-muted" style={{ margin: '0 0 10px' }}>
        Only {SECTION_TEXT[section].label} widgets can go on a {SECTION_TEXT[section].label} dashboard. Widgets you cannot see are greyed out with the reason.
      </p>
      {options.length ? (
        <div className="ab-d-pick">
          {options.map((w) => {
            const block = blockOf(w);
            return (
              <button key={w.id} type="button" disabled={Boolean(block)} onClick={() => onPick(w)}>
                <span className="ab-d-pickh">
                  <b>{w.name}</b>
                  <span className="ab-d-wsz">{SIZE_WORD[w.size]}</span>
                </span>
                <small>{block ? `${block.title}. ${block.why}` : w.desc}</small>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="ab-muted">Every widget for this section is already on the dashboard.</p>
      )}
    </Panel>
  );
};

const NewDashboard = ({
  section, templates, busy, onCancel, onCreate,
}: {
  section: DashSection;
  templates: Dashboard[];
  busy: boolean;
  onCancel: () => void;
  onCreate: (name: string, templateId: string) => void;
}) => {
  const [name, setName] = useState(`My ${SECTION_TEXT[section].label} dashboard`);
  const [tpl, setTpl] = useState(templates[0]?.id || 'blank');
  return (
    <Panel title={`New ${SECTION_TEXT[section].label} dashboard`}>
      <div className="ab-d-new-form">
        <label className="ab-fld">
          <span>Name</span>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="ab-d-tpl" role="radiogroup" aria-label="Start from">
          {[...templates, { id: 'blank', name: 'Blank', widgets: [] } as unknown as Dashboard].map((t) => (
            <label key={t.id} className={tpl === t.id ? 'on' : ''}>
              <input type="radio" name="tpl" checked={tpl === t.id} onChange={() => setTpl(t.id)} />
              <b>{t.name}</b>
              <small>{t.widgets.length ? `${t.widgets.length} widgets` : 'An empty board'}</small>
            </label>
          ))}
        </div>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          This dashboard can only hold {SECTION_TEXT[section].label} widgets. Only you see it.
        </p>
        <div className="ab-d-bc">
          <button type="button" className="ab-btn ghost" onClick={onCancel}>Cancel</button>
          <button type="button" className="ab-btn pri" disabled={busy} onClick={() => onCreate(name, tpl)}>{busy ? 'Creating' : 'Create'}</button>
        </div>
      </div>
    </Panel>
  );
};

export default DashboardsPage;
