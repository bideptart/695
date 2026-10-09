/* Admin › People › Reserved numbers, in the People kit's table.
 *
 * Kept from the screen before the prototype (the owner asked for it to stay):
 * numbers nobody and nothing answers, and numbers released from a person,
 * which sit in ageing and are never put back on sale. Same data, same words;
 * only the look changed. */
import { FC } from 'react';
import { Hash } from 'lucide-react';

export interface ReservedNumber {
  number: string;
  kind: 'unassigned' | 'released';
  since: string;
  note: string;
}

const ReservedNumbers: FC<{ rows: ReservedNumber[]; loading: boolean }> = ({ rows, loading }) => (
  <div className="pk-card ppl-listcard">
    <div className="pk-tblwrap" data-people-scroll>
      <table className="pk-tbl ppl-tbl">
        <thead>
          <tr>
            <th>Number</th>
            <th>Why it is free</th>
            <th className="ppl-hide-sm">Since</th>
            <th className="ppl-hide-sm">Note</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={4} className="ppl-msg">
                Loading…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={4}>
                <div className="pk-empty">
                  <Hash aria-hidden="true" />
                  <b>No free numbers</b>
                  <span>No unassigned or released numbers. A number freed by removing a person appears here.</span>
                </div>
              </td>
            </tr>
          ) : (
            rows.map((n) => (
              <tr key={`${n.kind}-${n.number}`}>
                <td className="pk-num">{n.number}</td>
                <td>
                  {n.kind === 'released' ? (
                    <span className="pk-tag warn">Released: in ageing, not for sale yet</span>
                  ) : (
                    <span className="pk-tag ok">Unassigned: free to give to someone</span>
                  )}
                </td>
                <td className="ppl-hide-sm ppl-dim">{n.since ? String(n.since).slice(0, 10) : 'Not reported'}</td>
                <td className="ppl-hide-sm ppl-dim">{n.note || ''}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  </div>
);

export default ReservedNumbers;
