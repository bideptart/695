import { useEffect, useMemo, useState } from 'react';
import { Ic } from '@/components/mcm/icons';
import { EmptyState, Panel, Pill, SkelBlock, Timer } from '../kit/ui';
import { STATE_LABEL, STATE_ORDER, STATE_TONE, personNow, presenceFor, signedInSince, spanText, type StateKey } from '../phone/presence-model';
import { MonitorButtons, type Monitor } from './monitor-actions';
import { PersonName } from './monitor-cells';
import { type LiveRow, type MonQueue, type PeopleIndex } from './monitor-model';

/* Monitoring › By agent: who is on what. One card per person in the viewer's
   scope (the people list Calls & presence reads), with their presence and,
   when they are on a call, the call and the supervisor actions. The presence
   service sends no time for a status change, so an idle person's time is the
   time since they signed in, said as such. */

const PAGE = 48;

const useNow = (ms = 30_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

export const AgentsView = ({
  people,
  rows,
  queues,
  presence,
  active,
  monitor,
}: {
  people: PeopleIndex;
  rows: LiveRow[];
  queues: MonQueue[];
  presence: any[];
  active: any[];
  monitor: Monitor;
}) => {
  const nowMs = useNow();
  const [st, setSt] = useState<'all' | StateKey>('all');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const cards = useMemo(
    () =>
      people.list.map((p) => {
        const now = personNow(p.ext, presence, active);
        const row = now.call ? rows.find((r) => r.call === now.call) || null : null;
        return { p, now, row, presence: presenceFor(presence, p.ext) };
      }),
    [people.list, presence, active, rows],
  );
  const counts = useMemo(() => {
    const m = new Map<StateKey, number>();
    cards.forEach((c) => m.set(c.now.key, (m.get(c.now.key) || 0) + 1));
    return m;
  }, [cards]);
  const needle = q.trim().toLowerCase();
  const shown = cards
    .filter((c) => (st === 'all' || c.now.key === st) && (!needle || c.p.name.toLowerCase().includes(needle) || c.p.ext.includes(needle)))
    .sort((a, b) => STATE_ORDER.indexOf(a.now.key) - STATE_ORDER.indexOf(b.now.key) || a.p.name.localeCompare(b.p.name));
  const page = all ? shown : shown.slice(0, PAGE);
  const qName = (id: string) => queues.find((x) => x.id === id)?.name || '';

  if (people.roster.isPending && !people.list.length) return <SkelBlock rows={6} label="Loading people…" />;
  if (people.roster.isError && !people.list.length)
    return <EmptyState title="Could not load the people list">Try again in a moment.</EmptyState>;

  const detail = (c: (typeof cards)[number]) => {
    const r = c.row;
    if (r) {
      const other = r.party.name || r.party.number || 'an unknown number';
      const queue = r.queueId ? qName(r.queueId) : '';
      return (
        <>
          {r.state === 'ringing' ? 'Ringing · ' : r.dir === 'out' ? 'Calling ' : 'With '}
          {other}
          {queue ? ` · ${queue}` : ''}
          {r.clock ? (
            <>
              {' · '}
              <Timer since={r.clock} />
            </>
          ) : null}
        </>
      );
    }
    if (c.now.key === 'call') return 'On a call the board has not listed yet';
    if (c.now.key === 'offline') return 'Signed out';
    const since = signedInSince(c.presence);
    const label = c.now.key === 'available' ? 'Free' : STATE_LABEL[c.now.key];
    return since ? `${label} · signed in ${spanText(nowMs - since)} ago` : label;
  };

  return (
    <>
      <div className="mon-agbar">
        <div className="ab-chips" role="group" aria-label="Filter by status">
          <button type="button" className="ab-chip" aria-pressed={st === 'all'} onClick={() => setSt('all')}>
            Everyone <span className="ab-ct-n">{cards.length}</span>
          </button>
          {STATE_ORDER.filter((k) => counts.get(k)).map((k) => (
            <button key={k} type="button" className="ab-chip" aria-pressed={st === k} onClick={() => setSt(k)}>
              {STATE_LABEL[k]} <span className="ab-ct-n">{counts.get(k)}</span>
            </button>
          ))}
        </div>
        <label className="pr-search">
          <Ic n="search" size={13} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or extension" aria-label="Find a person by name or extension" />
        </label>
      </div>
      <Panel title="Who is on what" right={<span className="ab-small ab-muted">Click a name for that person's reports</span>}>
        {page.length ? (
          <div className="mon-astrip" data-testid="mon-agent-cards">
            {page.map((c) => (
              <div key={c.p.uuid || c.p.ext || c.p.name} className={`mon-acard${c.row ? ' oncall' : ''}`} data-person={c.p.ext}>
                <div className="mon-ah">
                  <PersonName person={c.p} ext={c.p.ext} sub={c.p.ext ? `Ext ${c.p.ext}` : 'No extension'} />
                  <Pill tone={STATE_TONE[c.now.key]} dot>
                    {STATE_LABEL[c.now.key]}
                  </Pill>
                </div>
                <div className="mon-ad">{detail(c)}</div>
                {c.row ? (
                  <MonitorButtons
                    call={c.row.call}
                    monitor={monitor}
                    who={c.p.name}
                    agentUuid={c.p.uuid}
                    caller={c.row.party.name || c.row.party.number}
                  />
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="Nobody matches" icon="users">
            {cards.length ? 'Pick another status or clear the search.' : 'People you look after appear here once they are added to the company.'}
          </EmptyState>
        )}
        {shown.length > PAGE ? (
          <div className="mon-more">
            <button type="button" className="ab-btn sm" onClick={() => setAll((v) => !v)}>
              {all ? `Show the first ${PAGE}` : `Show all ${shown.length}`}
            </button>
          </div>
        ) : null}
      </Panel>
    </>
  );
};
