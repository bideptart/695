/* Campaign › Setup › Call scripts, in the shape of the owner's
 * campaigns-role prototype (`scrScripts`): a list of scripts on the left, the
 * chosen one read-only on the right, and "See it as an agent" walking a
 * pretend call through it.
 *
 * Everything that changes a script still goes through what did it before:
 * the editor drawer (add-edit-script.tsx), "Start from" (start-from.tsx),
 * Publish / Unpublish on the same save route, and Delete on the same delete
 * route. Scripts have no versions on the server - a saved change reaches
 * agents on their next call - so the screen never shows one. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Copy, Eye, FileText, Info, Layers, Pencil, Plus, Trash2, Undo2, Upload } from 'lucide-react';
import { campaignList, deleteCallScript, getCallScript, upsertCallScript } from '@/services/api';
import { isPublished, pagesOf } from '@/lib/script-pages';
import { sampleScriptValues } from '@/lib/script-variables';
import { convertDateFormateApis, getObjectLength, handleAlert } from '@/lib/utils';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import ScriptPagesViewer from '@/components/custom/script-pages-viewer';
import AlertConfirm from '@/components/custom/alert-confirm';
import { Btn, Card, CxPage, Denied, Notice, PageHead, Seg, Tag, ViewOnly } from '../shared/cx';
import ScriptForm from './add-edit-script';
import StartFrom from './start-from';
import ScriptPreviewModal from './script-preview-modal';
import ScriptAnswersView from './script-answers-view';
import QuestionBuilder from './question-builder';
import { QuestionOutline, QuestionPreviewModal } from './question-parts';
import { questionScriptOf, stepsOf, toStoredScript } from '@/lib/question-script';
import { embedHost, kindLabel, summarisePages, tokensAsWords, walkScript } from './script-outline';
import '../campaign-admin-polish.css';
import './call-scripts.css';

const MODE_WORD: Record<string, string> = {
  PREVIEW: 'Preview',
  PROGRESSIVE: 'Progressive',
  PREDICTIVE: 'Predictive',
  QUEUE: 'Queue',
};
const modeWord = (m: unknown) => MODE_WORD[String(m || '').toUpperCase()] || 'Campaign';

const idOf = (row: any): string => String(row?._id || row?.uuid || '');

/* A question script keeps its draft/published state inside its own content
   (the save route refuses a top-level `status`); any other script says it on
   `status`, as before. */
const scriptIsPublished = (row: any): boolean => {
  const qs = questionScriptOf(row);
  return qs ? qs.status !== 'draft' : isPublished(row);
};

const CallScripts = () => {
  const access = useCampaignAccess();
  const { features } = useCompanyFeatures();
  /* The per-action boxes these buttons always checked. The role tier is
     checked on top (see useCampaignAccess), never instead. */
  const scriptAccess = features?.plan_features?.campaign?.action || {};
  const queryClient = useQueryClient();

  /* Scripts and templates share one store; the screen shows one or the other. */
  const [view, setView] = useState<'scripts' | 'templates'>('scripts');
  const [selectedId, setSelectedId] = useState('');
  const [reading, setReading] = useState<'outline' | 'full'>('outline');
  const [pretendOutcome, setPretendOutcome] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  /* Call scripts › this script › Answers, in place of the list. */
  const [answersOpen, setAnswersOpen] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState<any>(null);
  /* The editor opens in the right-hand card, in place of the read view. `row`
     is the script being changed, or null for a new one (then `starter` says
     what it begins from). */
  const [editing, setEditing] = useState<{ row: any } | null>(null);
  const editRef = useRef<HTMLDivElement | null>(null);
  /* Bring the editor into view whole, so its Save / Publish row is on screen. */
  useEffect(() => {
    if (!editing) return;
    const align = () => {
      const card = editRef.current;
      const scroller = card?.closest('.cx-scr-page') as HTMLElement | null;
      if (!card || !scroller) return;
      /* Only the page scrolls - scrollIntoView would drag the whole app shell. */
      scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
    };
    align();
    /* The text editor remounts about half a second in and may move focus. */
    const timer = window.setTimeout(align, 700);
    return () => window.clearTimeout(timer);
  }, [editing]);
  const [startFromOpen, setStartFromOpen] = useState(false);
  /* A new script begins from something: the form opens with this filled in. */
  const [starter, setStarter] = useState<any>(null);

  const canView = access.can('scriptsView');
  const canEdit = access.can('scriptsEdit');

  /* The same list route the table used, one call for the whole list. The key
     starts with the table's old key, so the editor's own invalidation
     (getCallScript-scripts / -templates) still refreshes it. */
  const { data: listData, isLoading } = useQuery({
    queryKey: [`getCallScript-${view}`, 'cx-split'],
    enabled: canView,
    queryFn: () =>
      getCallScript({
        page: 1,
        limit: 200,
        filters: [{ key: 'isTemplate', value: view === 'templates' }],
        sort: { key: 'createdAt', desc: true },
      }),
  });
  const rows: any[] = useMemo(() => listData?.data?.data?.result?.rows || [], [listData]);
  const total: number = Number(listData?.data?.data?.result?.total) || rows.length;

  /* Which campaigns point at which script: each campaign row carries its
     `script`. Same key and request as the Campaigns page's own full pull, so
     the two share one cache entry. */
  const { data: campaignRows, isError: campaignsFailed } = useQuery({
    queryKey: ['campaignListForKpis'],
    enabled: canView && view === 'scripts',
    queryFn: () => campaignList({ page: 1, limit: 500, filters: [], sort: { key: 'createdAt', desc: true } }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    refetchOnWindowFocus: false,
  });
  /* If no campaign row has a `script` key at all, this server does not send
     it, and "not used" would be a guess. */
  const usageKnown =
    !campaignsFailed &&
    Array.isArray(campaignRows) &&
    (campaignRows.length === 0 || campaignRows.some((c: any) => c && typeof c === 'object' && 'script' in c));
  const usedBy = useMemo(() => {
    const map = new Map<string, string[]>();
    (Array.isArray(campaignRows) ? campaignRows : []).forEach((c: any) => {
      const sid = String(c?.script || '');
      if (!sid) return;
      map.set(sid, [...(map.get(sid) || []), String(c?.name || 'Unnamed campaign')]);
    });
    return map;
  }, [campaignRows]);

  useEffect(() => {
    if (!rows.length) return;
    if (!rows.some((r) => idOf(r) === selectedId)) setSelectedId(idOf(rows[0]));
  }, [rows, selectedId]);

  const selected = rows.find((r) => idOf(r) === selectedId) || null;
  const selectedQs = useMemo(() => questionScriptOf(selected), [selected]);
  const pages = useMemo(() => pagesOf(selected), [selected]);
  const summaries = useMemo(() => summarisePages(pages), [pages]);
  const stepCount = useMemo(
    () => (selectedQs ? stepsOf(selectedQs).length : walkScript(pages, {}, {}).steps.length),
    [selectedQs, pages],
  );
  const sampleValues = useMemo(() => sampleScriptValues(), []);
  const isQueueScript = String(selected?.dialMethod || '').toUpperCase() === 'QUEUE';
  const isTemplate = Boolean(selected?.isTemplate);
  const selectedUse = selected && usageKnown ? usedBy.get(idOf(selected)) || [] : [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['getCallScript'] });
    queryClient.invalidateQueries({ queryKey: [`getCallScript-${view}`] });
  };

  const { mutate: mutateDeleteScript, isPending: isPendingDeleteScript } = useMutation({
    mutationFn: deleteCallScript,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.message || 'Call script deleted successfully!',
          type: 'success',
        });
        setShowDeleteConfirmation(null);
        setSelectedId('');
        invalidate();
      }
    },
  });

  /* Publish / Unpublish: the same save route, with the row's own content and
     the new status. The server refuses an unpublish while a campaign or a
     queue still points at the script, and says which. */
  const { mutate: mutateStatus, isPending: isPendingStatus } = useMutation({
    mutationFn: upsertCallScript,
    onSuccess: (_data, variables: any) => {
      handleAlert({
        text:
          (questionScriptOf(variables)?.status ?? variables?.status) === 'published'
            ? 'Script published.'
            : 'Script unpublished.',
        type: 'success',
      });
      invalidate();
    },
  });
  const setStatus = (row: any, status: 'draft' | 'published') => {
    const qs = questionScriptOf(row);
    if (qs) {
      mutateStatus({
        uuid: row?._id,
        name: row?.name,
        dialMethod: row?.dialMethod,
        description: row?.description || '',
        isTemplate: Boolean(row?.isTemplate),
        script: toStoredScript({ ...qs, status }),
      });
      return;
    }
    mutateStatus({
      uuid: row?._id,
      name: row?.name,
      dialMethod: row?.dialMethod,
      description: row?.description || '',
      isTemplate: Boolean(row?.isTemplate),
      script: row?.script || [],
      ...(Array.isArray(row?.pages) && row.pages.length ? { pages: row.pages } : {}),
      status,
    });
  };

  if (!canView) {
    return (
      <CxPage className="cx-scr-page">
        <Denied
          title="Scripts appear on your call screen"
          text="When a campaign call comes to you, its script opens beside the customer's details."
        />
      </CxPage>
    );
  }

  if (answersOpen && selected && !selected?.isTemplate) {
    return (
      <CxPage className="cx-scr-page">
        <ScriptAnswersView
          script={selected}
          campaigns={Array.isArray(campaignRows) ? campaignRows : []}
          onBack={() => setAnswersOpen(false)}
        />
      </CxPage>
    );
  }

  const editReason =
    access.why('scriptsEdit') || (scriptAccess?.edit ? '' : 'Your role does not allow editing scripts.');
  const addReason =
    access.why('scriptsEdit') || (scriptAccess?.add ? '' : 'Your role does not allow adding scripts.');
  const deleteReason =
    access.why('scriptsEdit') ||
    (selectedUse.length ? `In use by ${selectedUse.join(', ')} — take it off them first.` : '');

  const closeEditor = () => {
    setEditing(null);
    setStarter(null);
  };
  const openEditor = (row: any) => {
    setStarter(null);
    setEditing({ row });
  };
  /* Duplicate opens the editor on an unsaved copy, the same way "Start from"
     a saved template does. Nothing exists until it is saved. */
  const duplicate = (row: any) => {
    const base = String(row?.name || 'Script').slice(0, 40);
    let name = `${base} (copy)`;
    let n = 2;
    while (rows.some((r) => String(r?.name || '').toLowerCase() === name.toLowerCase())) {
      name = `${base} (copy ${n})`;
      n += 1;
    }
    setStarter({
      name,
      dialMethod: row?.dialMethod || 'PREVIEW',
      description: row?.description || '',
      script: JSON.parse(JSON.stringify(row?.script || [])),
      ...(Array.isArray(row?.pages) && row.pages.length ? { pages: JSON.parse(JSON.stringify(row.pages)) } : {}),
    });
    setEditing({ row: null });
  };

  const publishedCount = rows.filter((r) => scriptIsPublished(r)).length;
  const edited = selected?.updatedAt || selected?.createdAt;
  const editedBy = selected?.updatedByName || selected?.createdByName;
  const pageName = (id: string) => {
    const to = pages.findIndex((p) => p.id === id);
    return to >= 0 ? pages[to].title || `Page ${to + 1}` : 'a missing page';
  };

  const statusTag = (row: any) =>
    row?.isTemplate ? (
      <Tag tone="acc">Template</Tag>
    ) : scriptIsPublished(row) ? (
      <Tag tone="ok">Published</Tag>
    ) : (
      <Tag>Draft</Tag>
    );

  const rowLine = (row: any) => {
    if (row?.isTemplate) return `${modeWord(row?.dialMethod)} · starting point`;
    if (String(row?.dialMethod || '').toUpperCase() === 'QUEUE') return 'Queue · chosen in each queue';
    if (!usageKnown) return modeWord(row?.dialMethod);
    const n = (usedBy.get(idOf(row)) || []).length;
    return `${modeWord(row?.dialMethod)} · ${n ? `used by ${n}` : 'not used'}`;
  };

  const banner = () => {
    if (!selected) return null;
    if (isTemplate)
      return (
        <Notice icon={Info}>
          A template is a starting point offered when someone presses <b>New script</b>. It is never offered to a
          campaign or a queue.
        </Notice>
      );
    if (!scriptIsPublished(selected))
      return (
        <Notice icon={Info} tone="edit">
          <b>Draft.</b> No campaign, queue or agent sees it until you press <b>Publish</b>.
        </Notice>
      );
    if (isQueueScript)
      return (
        <Notice icon={Info}>
          A queue script — each queue picks its script in Phone system › Call queues, so which queues use it isn't
          counted here. A saved change reaches agents on their next call.
        </Notice>
      );
    if (!usageKnown)
      return (
        <Notice icon={Info}>
          Which campaigns use this script couldn't be read just now. A saved change reaches agents on their next call.
        </Notice>
      );
    return (
      <Notice icon={Info}>
        {selectedUse.length ? (
          <>
            Used by <b>{selectedUse.join(', ')}</b>.{' '}
          </>
        ) : (
          <>Not used by any campaign yet — pick it in a campaign's settings to put it on agents' call screens. </>
        )}
        Scripts have no versions: a saved change reaches agents on their next call, running campaigns included.
      </Notice>
    );
  };

  const outline = () => (
    <div className="cx-scr-outline">
      {summaries.map((s) => {
        const rules = s.page.rules;
        const empty = !s.paragraphs.length && !s.inputs.length && !s.embeds.length && !s.page.choices.length;
        return (
          <section key={s.page.id}>
            <p className="cx-ruleh cx-scr-sec">
              {s.title}
              {s.index === 0 && pages.length > 1 ? <span> · opens the call</span> : null}
            </p>
            {s.paragraphs.length ? (
              <div className="cx-scr-qrow">
                <div>
                  <b className="cx-scr-say">{tokensAsWords(s.paragraphs.join(' '))}</b>
                  <span>Read aloud</span>
                </div>
              </div>
            ) : null}
            {s.inputs.map((input) => (
              <div className="cx-scr-qrow" key={input.key}>
                <div>
                  <b>{input.label}</b>
                  <span>Answer: {kindLabel(input)}</span>
                </div>
                <div className="cx-scr-qtags">
                  {input.required ? <Tag tone="warn">Required</Tag> : null}
                  <Tag tone="acc" title={`Saved under "${input.key}" on the call and on the person's record`}>
                    Saves to: {input.label}
                  </Tag>
                </div>
              </div>
            ))}
            {s.embeds.map((url, i) => (
              <div className="cx-scr-qrow" key={`e${i}`}>
                <div>
                  <b>Shows a web page beside the script</b>
                  <span>{embedHost(url)}</span>
                </div>
              </div>
            ))}
            {s.page.choices.length ? (
              <div className="cx-scr-qrow">
                <div>
                  <b>Choices at the bottom of the page</b>
                  <span>{s.page.choices.join(' / ')} — steers the script, not saved</span>
                </div>
              </div>
            ) : null}
            {rules.length ? (
              <ul className="cx-scr-rules">
                {rules.map((r, i) => (
                  <li key={i}>
                    {r.on === 'choice' ? `“${r.value}”` : `When the outcome is “${r.value}”`} → {pageName(r.page)}
                  </li>
                ))}
              </ul>
            ) : null}
            {empty ? <p className="cx-scr-none">Nothing on this page yet.</p> : null}
          </section>
        );
      })}
    </div>
  );

  /* The editor, in the card where the script was read. */
  const editRow = editing?.row || null;
  const editIsLive = Boolean(editRow) && !editRow?.isTemplate && scriptIsPublished(editRow);
  /* A question script opens in the question builder, a page script in the
     page editor - for a stored row, a duplicate or a starting point alike. */
  const editQs = editing ? questionScriptOf(editRow || starter) : null;
  const editCard = editing ? (
    <div className="cx-card cx-scr-right cx-scr-editing" ref={editRef}>
      <div className="cx-card-h cx-scr-head">
        <Pencil className="cx-i" aria-hidden="true" />
        <h3 className="cx-scr-name">
          {editRow ? editRow?.name || 'Untitled script' : view === 'templates' ? 'New template' : 'New script'}
        </h3>
        {editRow ? statusTag(editRow) : <Tag>Draft</Tag>}
        <span className="r">
          Editing{editRow?.isTemplate || (!editRow && view === 'templates') ? ' a template' : ''}
        </span>
      </div>
      <div className="cx-scr-edbanner">
        <Notice icon={Pencil} tone="edit">
          {editIsLive ? (
            <>
              <b>You're editing a live script.</b> Saving keeps it published: agents see the change on their next
              call, running campaigns included. Press <b>Unpublish</b> to take it off the call screen.
            </>
          ) : (
            <>
              <b>{editRow ? "You're editing a draft." : "You're writing a new script."}</b> Nothing changes for agents
              until you press <b>Publish</b>.
            </>
          )}
        </Notice>
      </div>
      {editQs ? (
        <QuestionBuilder
          isEdit={getObjectLength(editRow)}
          data={editRow || starter}
          startAsTemplate={view === 'templates'}
          handleClose={closeEditor}
        />
      ) : (
        <ScriptForm
          inline
          isEdit={getObjectLength(editRow)}
          data={editRow || starter}
          startAsTemplate={view === 'templates'}
          handleClose={closeEditor}
        />
      )}
    </div>
  ) : null;

  const right = editCard ? editCard : selected ? (
    <div className="cx-card cx-scr-right">
      <div className="cx-card-h cx-scr-head">
        <FileText className="cx-i" aria-hidden="true" />
        <h3 className="cx-scr-name">{selected?.name || 'Untitled script'}</h3>
        {statusTag(selected)}
        <span className="r">
          {stepCount === 1 ? '1 step' : `${stepCount} steps`}
          {editedBy ? ` · ${editedBy}` : ''}
          {edited ? ` · ${convertDateFormateApis(edited, 'D MMM')}` : ''}
        </span>
      </div>
      <div className="cx-scr-body">
        {banner()}
        {selected?.description ? <p className="cx-scr-desc">{selected.description}</p> : null}
        {selectedQs ? (
          <QuestionOutline qs={selectedQs} />
        ) : (
          <>
        <div className="cx-scr-readbar">
          <Seg
            label="How to read it"
            value={reading}
            onChange={setReading}
            options={[
              { value: 'outline', label: 'Outline' },
              { value: 'full', label: 'Full text' },
            ]}
          />
          {reading === 'full' ? (
            <label className="cx-scr-pretend">
              Pretend the outcome is
              <input
                className="cx-inp"
                value={pretendOutcome}
                onChange={(e) => setPretendOutcome(e.target.value)}
                placeholder="e.g. Callback"
              />
            </label>
          ) : null}
        </div>
        {reading === 'outline' ? (
          outline()
        ) : (
          /* The script exactly as the agent's panel shows it, page by page,
             with sample details where a live call fills in names. The outcome
             box walks a branch that only opens after a call is labelled. */
          <div className="cx-scr-full">
            <p className="cx-scr-shn">Sample details stand in for the real caller, agent and company.</p>
            <div className="cx-scr-fullbox">
              <ScriptPagesViewer
                pages={pages}
                values={sampleValues}
                disposition={pretendOutcome}
                resetKey={idOf(selected)}
              />
            </div>
          </div>
        )}
          </>
        )}
      </div>
      <div className="cx-foot cx-scr-foot">
        <Btn icon={Copy} reason={addReason} onClick={() => duplicate(selected)}>
          Duplicate
        </Btn>
        <Btn icon={Trash2} tone="danger" reason={deleteReason} onClick={() => setShowDeleteConfirmation(selected)}>
          Delete
        </Btn>
        {!isTemplate ? (
          /* The answers agents recorded against this script's questions:
             per question and call by call (script-answers-view.tsx). */
          <Btn
            icon={BarChart3}
            title="See the answers agents recorded against this script's questions"
            onClick={() => setAnswersOpen(true)}
          >
            Answers
          </Btn>
        ) : null}
        <span className="grow" />
        {!isTemplate ? (
          <Btn
            icon={scriptIsPublished(selected) ? Undo2 : Upload}
            reason={
              editReason ||
              (selectedQs && !scriptIsPublished(selected) && !stepCount
                ? 'Add at least one question first — press Edit this script.'
                : '')
            }
            disabled={isPendingStatus}
            onClick={() => setStatus(selected, scriptIsPublished(selected) ? 'draft' : 'published')}
          >
            {scriptIsPublished(selected) ? 'Unpublish' : 'Publish'}
          </Btn>
        ) : null}
        <Btn icon={Pencil} tone="primary" reason={editReason} onClick={() => openEditor(selected)}>
          {isTemplate ? 'Edit this template' : 'Edit this script'}
        </Btn>
      </div>
    </div>
  ) : null;

  const viewSwitch = (
    <Seg
      label="Scripts or templates"
      value={view}
      onChange={(v) => {
        setView(v);
        setSelectedId('');
        closeEditor();
      }}
      options={[
        { value: 'scripts', label: 'Scripts' },
        { value: 'templates', label: 'Templates' },
      ]}
    />
  );
  const showSplit = !isLoading && (rows.length > 0 || Boolean(editing));

  const noun = view === 'templates' ? (total === 1 ? 'template' : 'templates') : total === 1 ? 'script' : 'scripts';
  const left = (
    <Card
      className="cx-scr-left"
      foot={
        <span>
          {total} {noun}
          {view === 'scripts' ? ` · ${publishedCount} published` : ''}
          {total > rows.length ? ` · first ${rows.length} shown` : ''}
        </span>
      }
    >
      <div className="cx-toolbar cx-cardbar cx-scr-viewbar">{viewSwitch}</div>
      <div className="cx-scr-list" role="listbox" aria-label={view === 'templates' ? 'Templates' : 'Scripts'}>
        {rows.map((row) => (
          <button
            key={idOf(row)}
            type="button"
            role="option"
            aria-selected={idOf(row) === selectedId}
            className={`cx-scr-srow${idOf(row) === selectedId ? ' on' : ''}`}
            disabled={Boolean(editing)}
            title={editing ? 'Save or throw away the change first.' : undefined}
            onClick={() => setSelectedId(idOf(row))}
          >
            <span className="cx-scr-srow-top">
              <b>{row?.name || 'Untitled script'}</b>
              {statusTag(row)}
            </span>
            <span>{rowLine(row)}</span>
          </button>
        ))}
      </div>
    </Card>
  );

  return (
    <CxPage className="cx-scr-page">
      <PageHead
        title="Call scripts"
        desc="What agents say and ask on a call."
        info="What the agent says and asks. Answers are saved to the person's record, so the next call — and the reports — can use them."
        actions={
          <>
            <Btn icon={Eye} reason={selected ? '' : 'Pick a script first.'} onClick={() => setPreviewOpen(true)}>
              See it as an agent
            </Btn>
            <Btn icon={Plus} tone="primary" reason={addReason} onClick={() => setStartFromOpen(true)}>
              {view === 'templates' ? 'New template' : 'New script'}
            </Btn>
          </>
        }
      />
      {!canEdit ? (
        <ViewOnly>Scripts are written by owners and supervisors; you can read them and see them as an agent.</ViewOnly>
      ) : null}
      {/* With the list on screen the switch heads the list column; while
          loading or empty it stands on its own above the card. */}
      {showSplit ? null : <div className="cx-toolbar cx-scr-toolbar">{viewSwitch}</div>}

      {!showSplit && isLoading ? (
        <Card>
          <div className="cx-card-b cx-scr-wait">Loading {view === 'templates' ? 'templates' : 'scripts'}…</div>
        </Card>
      ) : !rows.length && !editing ? (
        <Card>
          <div className="cx-wempty">
            <Layers aria-hidden="true" />
            <b>{view === 'templates' ? 'No templates yet' : 'No call scripts yet'}</b>
            <span>
              {view === 'templates'
                ? 'Tick “Save as a template” on any script, or start one from the built-in set.'
                : 'Start from a built-in template and change the wording to yours.'}
            </span>
          </div>
        </Card>
      ) : (
        <div className={`cx-split cx-scr-split${editing ? ' is-editing' : ''}${editQs ? ' is-qs' : ''}`}>
          {left}
          {right}
        </div>
      )}

      <StartFrom
        open={startFromOpen}
        onClose={() => setStartFromOpen(false)}
        onPick={(start) => {
          setStarter(start);
          setStartFromOpen(false);
          setEditing({ row: null });
        }}
      />

      {selected && selectedQs ? (
        <QuestionPreviewModal
          qs={selectedQs}
          name={selected?.name || 'Script'}
          statusText={scriptIsPublished(selected) ? 'Published' : 'Draft'}
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          campaign={selectedUse[0]}
        />
      ) : selected ? (
        <ScriptPreviewModal
          script={selected}
          open={previewOpen}
          onClose={() => setPreviewOpen(false)}
          campaign={selectedUse[0]}
        />
      ) : null}

      {!!showDeleteConfirmation && (
        <AlertConfirm
          {...{
            className: 'mcm-campaign-admin-dialog',
            headerText: 'Delete this script?',
            descriptionTextComp: (
              <div className="text-md">“{showDeleteConfirmation?.name || 'This script'}” will be deleted.</div>
            ),
            apiLoading: isPendingDeleteScript,
            onConfirm: () => {
              mutateDeleteScript({ uuid: idOf(showDeleteConfirmation) });
            },
            open: !!showDeleteConfirmation,
            setOpen: () => {
              setShowDeleteConfirmation(null);
            },
          }}
        />
      )}
    </CxPage>
  );
};

export default CallScripts;
