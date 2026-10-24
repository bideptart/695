/* Call Flow: the number's routing drawn as steps and branches, on React Flow.

   The picture is built from the forwarding form every render (lib/call-flow),
   and every edit on the canvas writes the form field the other tabs write. So
   this tab adds no stored data of its own: what it saves is what the switch
   reads today, and the other tabs always agree with it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import {
  Background, BackgroundVariant, Controls, MarkerType, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type Node, type NodeChange, type Connection,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './call-flow.css';
import {
  DESTINATION_LABEL, addGeoRule, addHoliday, buildFlow, layoutFlow, openBranches, readSlot,
  setCallerId, setSlot, type FlowForm, type FormPatch, type SlotId,
} from '@/lib/call-flow';
import { getScheduleHours } from '../utils';
import StepNode, { type StepNodeData } from './step-node';
import Palette, { DRAG_MIME } from './palette';
import StepPanel from './step-panel';
import { useForwardOptions } from './use-forward-options';

const nodeTypes = { step: StepNode };
const edgeDefaults = { type: 'smoothstep' as const, markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 } };

interface FloatingStep { id: string; type: string; position: { x: number; y: number } }

const Canvas = () => {
  const { setValue, getValues } = useFormContext();
  const watched = useWatch({ name: ['did_info', 'settings.callerId', 'settings.operational_hours', 'callHandling.businessHours', 'geoRoutes'] });
  const [didInfo, callerId, operationalHours, businessHours, geoRoutes] = watched as any[];
  const { optionsFor, emptyMessageFor } = useForwardOptions();
  const { screenToFlowPosition, fitView } = useReactFlow();

  const form: FlowForm = useMemo(() => ({
    didName: didInfo?.did_name || '',
    siteName: didInfo?.site?.label || '',
    callerId,
    operationalHours,
    businessHours,
    geoRoutes,
    scheduleText: operationalHours?.value ? getScheduleHours(operationalHours.value) : '',
  }), [didInfo, callerId, operationalHours, businessHours, geoRoutes]);
  const flow = useMemo(() => buildFlow(form), [form]);
  const auto = useMemo(() => layoutFlow(flow), [flow]);

  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [floating, setFloating] = useState<FloatingStep[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);
  const seq = useRef(1);
  const say = (m: string) => { setToast(m); window.clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(''), 2800); };

  const apply = useCallback((patch: FormPatch) => {
    patch.forEach(([path, value]) => setValue(path as any, value, { shouldDirty: true }));
  }, [setValue]);
  const setPath = useCallback((path: string, value: unknown) => setValue(path as any, value, { shouldDirty: true }), [setValue]);
  /* `form` is rebuilt from the watch; a write that follows another in the
     same tick must read the latest values, not the render's. */
  const liveForm = (): FlowForm => {
    const v = getValues();
    return { ...form, callerId: v.settings?.callerId, operationalHours: v.settings?.operational_hours, businessHours: v.callHandling?.businessHours, geoRoutes: v.geoRoutes };
  };

  const nodes: Node<StepNodeData>[] = useMemo(() => [
    ...flow.steps.map((step) => ({
      id: step.id, type: 'step', position: moved[step.id] || auto[step.id] || { x: 0, y: 0 },
      data: { step }, selected: selected === step.id, deletable: step.type !== 'number' && step.type !== 'hours',
    })),
    ...floating.map((f) => ({
      id: f.id, type: 'step', position: moved[f.id] || f.position, selected: selected === f.id, deletable: true,
      data: { step: { id: f.id, kind: 'dest' as const, type: f.type, title: DESTINATION_LABEL[f.type] || f.type, sub: 'Not connected yet', outs: [] }, floating: true },
    })),
  ], [flow, auto, moved, floating, selected]);
  const edges: Edge[] = useMemo(() => flow.edges.map((e) => ({ ...e, ...edgeDefaults })), [flow]);

  useEffect(() => { window.setTimeout(() => fitView({ padding: 0.12, duration: 0 }), 0); }, [flow.steps.length, fitView]);

  const onNodesChange = useCallback((changes: NodeChange<Node<StepNodeData>>[]) => {
    for (const c of changes) {
      if (c.type === 'position' && c.position) setMoved((m) => ({ ...m, [c.id]: c.position! }));
      if (c.type === 'select') setSelected((s) => (c.selected ? c.id : s === c.id ? null : s));
    }
  }, []);

  const branchOf = (stepId: string, handle: string | null | undefined) => flow.steps.find((s) => s.id === stepId)?.outs.find((o) => o.id === handle);

  const onConnect = useCallback((c: Connection) => {
    const branch = branchOf(c.source, c.sourceHandle);
    if (!branch?.slot) { say('That branch leads to the next rule and cannot be changed.'); return; }
    const slot: SlotId = branch.slot;
    const fl = floating.find((f) => f.id === c.target);
    if (fl) {
      apply(setSlot(liveForm(), slot, { type: fl.type, value: '', label: '' }));
      setFloating((list) => list.filter((f) => f.id !== fl.id));
      setMoved((m) => ({ ...m, [`dest:${slot}`]: m[fl.id] || fl.position }));
      setSelected(`dest:${slot}`);
      return;
    }
    const target = flow.steps.find((s) => s.id === c.target);
    if (!target || target.kind !== 'dest' || !target.slot) { say('A branch can only lead to a destination.'); return; }
    if (target.slot === slot) return;
    /* Pointing a branch at another branch's destination copies that choice
       into this slot: the form stores one destination per branch. */
    const copy = readSlot(liveForm(), target.slot);
    apply(setSlot(liveForm(), slot, copy));
    say(`${branch.label} now goes to ${target.title} as well.`);
  }, [flow, floating, apply]);

  const clearSlot = (slot: SlotId) => apply(setSlot(liveForm(), slot, { type: '' }));

  const onEdgesDelete = useCallback((deleted: Edge[]) => {
    deleted.forEach((e) => { const b = branchOf(e.source, e.sourceHandle); if (b?.slot) clearSlot(b.slot); });
  }, [flow]);

  const removeStep = (id: string) => {
    const fl = floating.find((f) => f.id === id);
    if (fl) { setFloating((list) => list.filter((f) => f.id !== id)); if (selected === id) setSelected(null); return; }
    const step = flow.steps.find((s) => s.id === id);
    if (!step) return;
    if (step.kind === 'dest' && step.slot) clearSlot(step.slot);
    else if (step.type === 'callerid') apply(setCallerId(liveForm(), false));
    else if (step.type === 'geo') { apply([['geoRoutes', []]]); say('All caller-location rules removed.'); }
    if (selected === id) setSelected(null);
  };
  const onNodesDelete = useCallback((deleted: Node[]) => { deleted.forEach((n) => removeStep(n.id)); }, [flow, floating, selected]);

  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const key = e.dataTransfer.getData(DRAG_MIME);
    if (!key) return;
    const f = liveForm();
    if (key === 'callerid') { apply(setCallerId(f, true, f.callerId?.value || [])); setSelected('callerid'); return; }
    if (key === 'geo') { apply(addGeoRule(f)); setSelected('geo'); say('Rule added. Type the digits it starts with, then draw its branch.'); return; }
    if (key === 'holiday') { apply(addHoliday(f)); setSelected('hours'); say('Custom day added. Give it a title and dates, then draw its branch.'); return; }
    const id = `new-${seq.current++}`;
    const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    setFloating((list) => [...list, { id, type: key, position: { x: p.x - 112, y: p.y - 20 } }]);
    setSelected(id);
    say(`${DESTINATION_LABEL[key] || key} added. Draw a line from a branch to it.`);
  };

  const selectedStep = nodes.find((n) => n.id === selected)?.data.step || null;
  const selectedFloating = !!floating.find((f) => f.id === selected);
  const open = openBranches(form);
  const hasCallerId = flow.steps.some((s) => s.type === 'callerid');

  return (
    <div className="call-flow-tab h-[calc(100vh_-_16.2rem)] min-h-[340px]">
      <Palette hasCallerId={hasCallerId} />
      <section className="call-flow-canvas" onDrop={onDrop} onDragOver={onDragOver} aria-label="Call flow canvas" data-testid="call-flow-canvas">
        <div className="call-flow-legend">
          <span><i style={{ background: '#6d28d9' }} />Rule</span>
          <span><i style={{ background: '#047857' }} />Destination</span>
          <span><i style={{ background: '#d97706' }} />Open branch</span>
          <span className="font-semibold text-gray-700" data-testid="call-flow-open-count">{open.length ? `${open.length} open branch${open.length > 1 ? 'es' : ''}` : 'Every branch leads somewhere'}</span>
        </div>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onConnect={onConnect}
          onEdgesDelete={onEdgesDelete}
          onNodesDelete={onNodesDelete}
          onPaneClick={() => setSelected(null)}
          deleteKeyCode={['Backspace', 'Delete']}
          minZoom={0.3}
          maxZoom={1.6}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          proOptions={{ hideAttribution: true }}
          defaultEdgeOptions={edgeDefaults}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
          <Controls showInteractive={false} />
        </ReactFlow>
        {toast ? <div className="call-flow-toast" role="status">{toast}</div> : null}
      </section>
      <StepPanel
        step={selectedStep}
        floating={selectedFloating}
        form={form}
        flow={flow}
        apply={apply}
        setPath={setPath}
        optionsFor={optionsFor}
        emptyMessageFor={emptyMessageFor}
        onRemove={() => selected && removeStep(selected)}
      />
    </div>
  );
};

const CallFlow = () => (
  <ReactFlowProvider>
    <Canvas />
  </ReactFlowProvider>
);

export default CallFlow;
