import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { handleAlert } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { PRODUCTS, type Reach } from '../nav';
import { EmptyState, PageHead, Panel } from '../kit/ui';
import { useMe } from '../data/phone-data';
import { DASH_RANGES, RANGE_LABELS, SECTION_TEXT, WIDGET_BY_ID, WIDGETS, type WidgetDef } from '../dashboards/widgets';
import { defaultsFor } from '../dashboards/defaults';
import { useBoards, type Block } from '../dashboards/use-boards';
import { Board } from '../dashboards/editor';
import { placeOf, withPlace } from '../dashboards/layout';
import { newId, type Dashboard, type DashboardWidget, type DashSection, type WidgetSize } from './analytics-store';
import '../dash.css';

/**
 * Dashboards: a person's own boards of report widgets, one set per product.
 *
 * Boards are saved on the person's account (see analytics-store.ts). Until they
 * save one, they see the ready-made boards for their access. A widget whose
 * page the person cannot open stays on the board as a locked tile that says
 * why, so a board built by one role is never silently emptied for another.
 */

/* A board as it is saved: every widget with its w and h (and the nearest S / M / L for older copies of the app). */
const laidOut = (d: Dashboard): Dashboard => ({
  ...d,
  widgets: d.widgets.map((x) => (WIDGET_BY_ID[x.id] ? withPlace(x, placeOf(x, WIDGET_BY_ID[x.id])) : x)),
});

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
    if (await persist(replace(laidOut(draft)), 'Dashboard saved.')) setDraft(null);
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
    const made: Dashboard = laidOut({ id: newId('dash'), name: name.trim() || 'My dashboard', section, range: template?.range || 'today', widgets });
    if (await persist([...list, made])) {
      go({ d: made.id });
      setDraft(made);
    }
  };

  const setWidgets = (widgets: DashboardWidget[]) => draft && setDraft({ ...draft, widgets });
  const add = (def: WidgetDef) => {
    if (!draft) return;
    setDraft({ ...draft, widgets: [...draft.widgets, withPlace({ id: def.id, size: def.size }, placeOf({ id: def.id, size: def.size }, def))] });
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
          {editing ? <EditNote section={S0.label} /> : null}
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
            onChange={setWidgets}
            onAdd={() => setAdding(true)}
          />
        </>
      )}
    </div>
  );
};

/* What edit mode lets a person do, and how, for a pointer and for a keyboard. */
const EditNote = ({ section }: { section: string }) => (
  <div className="ab-d-editnote ab-dx-note" role="note">
    <Ic n="sliders" size={14} />
    <div>
      <b>
        Drag a widget to move it.<span className="ab-dx-wide"> Drag its edge or corner to resize.</span>
      </b>
      <span className="ab-dx-wide">
        Keyboard: on a widget’s grip press Space, then the arrow keys, then Space to drop. On its corner, the arrow keys resize it. Remove with the bin, add {section} widgets with Add widget, and choose Done to save.
      </span>
      <span className="ab-dx-narrow">
        Your window is narrow, so widgets are shown one per row and resizing is off. Widen the window to resize them. You can still move and remove widgets; choose Done to save.
      </span>
    </div>
  </div>
);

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
