import { useEffect, useState } from 'react';
import { ListPlus, Plus, Trash2 } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Btn, Modal, Notice } from '@/pages/auto-dialer/shared/cx';
import { handleAlert } from '@/lib/utils';
import { previewSmartList, saveSmartList } from '@/services/api';
import {
  MAX_RULES,
  OP_LABEL,
  SMART_FIELDS,
  criteriaToDrafts,
  fieldOf,
  needsValue,
  rulesToCriteria,
  type RuleDraft,
  type SmartOp,
} from '@/lib/smart-list-rules';

/* "New smart list" in Leads (prototype: "A smart list fills itself from a
   rule"). The rule is saved on the list; the contacts service keeps the list's
   members in step with it (MCM_SMART_LISTS_V1), so campaigns read it like any
   other list. "Check" shows how many people match before saving. */

const errorText = (error: any, fallback: string) => {
  if (error?.response?.status === 404) return 'Smart lists need the contacts service update (apply-smart-lists.sh).';
  return error?.response?.data?.error?.message || error?.response?.data?.message || fallback;
};

const blankRule = (): RuleDraft => ({ field: 'city', op: 'eq', value: '' });

const SmartListModal = ({ open, group, onClose }: { open: boolean; group: any | null; onClose: () => void }) => {
  const queryClient: any = useQueryClient();
  const [name, setName] = useState('');
  const [match, setMatch] = useState<'all' | 'any'>('all');
  const [drafts, setDrafts] = useState<RuleDraft[]>([blankRule()]);
  const [problem, setProblem] = useState('');
  const [preview, setPreview] = useState<{ count: number; tooMany?: boolean; sample: any[] } | null>(null);

  useEffect(() => {
    if (!open) return;
    const back = group ? criteriaToDrafts(group?.filterCriteria) : { match: 'all' as const, drafts: [blankRule()] };
    setName(String(group?.groupName || group?.name || ''));
    setMatch(back.match);
    setDrafts(back.drafts.length ? back.drafts : [blankRule()]);
    setProblem('');
    setPreview(null);
  }, [open, group]);

  const update = (index: number, next: Partial<RuleDraft>) => {
    setPreview(null);
    setDrafts((rows) =>
      rows.map((row, i) => {
        if (i !== index) return row;
        const merged = { ...row, ...next };
        if (next.field) {
          const field = fieldOf(next.field);
          if (!field.ops.includes(merged.op)) merged.op = field.ops[0];
          merged.value = field.kind === 'bool' ? 'true' : field.kind === 'choice' ? field.choices?.[0] || '' : '';
        }
        return merged;
      }),
    );
  };

  const criteria = () => {
    const out = rulesToCriteria(match, drafts);
    if ('error' in out) {
      setProblem(out.error);
      return null;
    }
    setProblem('');
    return out.filterCriteria;
  };

  const check = useMutation({
    mutationFn: (filterCriteria: unknown) => previewSmartList({ filterCriteria }),
    onSuccess: (res: any) => setPreview(res?.data?.data || res?.data?.data?.result || null),
    onError: (error: any) => setProblem(errorText(error, 'Could not check the rule.')),
  });
  const save = useMutation({
    mutationFn: (filterCriteria: unknown) =>
      saveSmartList({ groupName: name.trim(), filterCriteria, ...(group?._id ? { groupId: String(group._id) } : {}) }),
    onSuccess: (res: any) => {
      const total = res?.data?.data?.smart?.total;
      handleAlert({
        text: `Smart list saved${typeof total === 'number' ? ` — ${total} ${total === 1 ? 'person matches' : 'people match'}` : ''}. It keeps itself up to date.`,
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['getGroupList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['getGroupListQuery'], exact: false });
      onClose();
    },
    onError: (error: any) => setProblem(errorText(error, 'Could not save the smart list.')),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={ListPlus}
      title={group ? `Edit ${group?.groupName || 'smart list'}` : 'New smart list'}
      sub="People join and leave this list by themselves as their details change."
      width={720}
      foot={
        <>
          <span className="grow" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            disabled={check.isPending}
            onClick={() => {
              const c = criteria();
              if (c) check.mutate(c);
            }}
          >
            {check.isPending ? 'Checking…' : 'Check who matches'}
          </Btn>
          <Btn
            tone="primary"
            disabled={save.isPending}
            onClick={() => {
              if (name.trim().length < 2) {
                setProblem('Give the list a name.');
                return;
              }
              const c = criteria();
              if (c) save.mutate(c);
            }}
          >
            {save.isPending ? 'Saving…' : 'Save smart list'}
          </Btn>
        </>
      }
    >
      <label className="cx-sl-field">
        <span>Name</span>
        <input className="cx-inp" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gold customers in Mumbai" />
      </label>
      <div className="cx-sl-match">
        <span>People who match</span>
        <select className="cx-inp" value={match} onChange={(e) => setMatch(e.target.value === 'any' ? 'any' : 'all')}>
          <option value="all">all of these rules</option>
          <option value="any">any of these rules</option>
        </select>
      </div>
      <div className="cx-sl-rules">
        {drafts.map((row, index) => {
          const field = fieldOf(row.field);
          return (
            <div className="cx-sl-rule" key={index}>
              <select className="cx-inp" aria-label="Field" value={row.field} onChange={(e) => update(index, { field: e.target.value })}>
                {SMART_FIELDS.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
              <select className="cx-inp" aria-label="Condition" value={row.op} onChange={(e) => update(index, { op: e.target.value as SmartOp })}>
                {field.ops.map((op) => (
                  <option key={op} value={op}>
                    {OP_LABEL[op]}
                  </option>
                ))}
              </select>
              {!needsValue(row.op) ? (
                <span className="cx-sl-none" />
              ) : field.kind === 'bool' ? (
                <select className="cx-inp" aria-label="Value" value={row.value} onChange={(e) => update(index, { value: e.target.value })}>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              ) : field.kind === 'choice' && row.op !== 'in' && row.op !== 'not_in' ? (
                <select className="cx-inp" aria-label="Value" value={row.value} onChange={(e) => update(index, { value: e.target.value })}>
                  {(field.choices || []).map((c) => (
                    <option key={c} value={c}>
                      {c.charAt(0) + c.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="cx-inp"
                  aria-label="Value"
                  type={field.kind === 'date' ? 'date' : field.kind === 'number' ? 'number' : 'text'}
                  value={row.value}
                  placeholder={row.op === 'in' || row.op === 'not_in' ? 'Separate values with commas' : field.hint || ''}
                  onChange={(e) => update(index, { value: e.target.value })}
                />
              )}
              <button
                type="button"
                className="cx-ib"
                aria-label="Remove this rule"
                disabled={drafts.length < 2}
                onClick={() => {
                  setPreview(null);
                  setDrafts((rows) => rows.filter((_, i) => i !== index));
                }}
              >
                <Trash2 aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <Btn
        small
        icon={Plus}
        reason={drafts.length >= MAX_RULES ? `At most ${MAX_RULES} rules.` : ''}
        onClick={() => {
          setPreview(null);
          setDrafts((rows) => [...rows, blankRule()]);
        }}
      >
        Add a rule
      </Btn>
      {problem ? <p className="cx-sl-err">{problem}</p> : null}
      {preview ? (
        <Notice icon={ListPlus} style={{ marginTop: 12, marginBottom: 0 }}>
          <b>
            {preview.tooMany ? 'More than 50,000 people match — narrow the rule.' : `${preview.count} ${preview.count === 1 ? 'person matches' : 'people match'}.`}
          </b>
          {preview.sample?.length ? ` For example: ${preview.sample.map((p: any) => p?.name || p?.phone).filter(Boolean).slice(0, 5).join(', ')}.` : ''}
        </Notice>
      ) : null}
    </Modal>
  );
};

export default SmartListModal;
