// Widget builder constants + the starter/derived configs a brand-new widget
// opens on. Ported from Chatwoot's components-next/captain/pageComponents/
// customTool/templates.js (the widget-relevant parts).

import type { WidgetConfig } from './types';

export const WIDGET_FIELD_TYPES = ['text', 'email', 'text_area', 'select'] as const;
export const FIELD_TYPES_FOR_WIDGET = ['text', 'email', 'text_area', 'select'];

// submit / open_url / send_message / call_tool / dismiss — the actions a widget
// button can take (open_url maps to onClick.type 'navigate').
export const WIDGET_BUTTON_ACTIONS = ['submit', 'open_url', 'send_message', 'call_tool', 'dismiss'] as const;

export const VISIBILITY_OPS = [
  'eq',
  'neq',
  'gt',
  'lt',
  'contains',
  'not_contains',
  'is_empty',
  'is_not_empty',
] as const;

// The operator dropdown in the state-condition builder — every declarable widget
// field type today (text, email, text_area, select; see FieldType in types.ts)
// holds a string, never a number, so "is greater than" / "is less than" have no
// meaningful field to apply to and only confuse the picker (e.g. offered for a
// Name or City field). Excluded here, not from VISIBILITY_OPS itself, since the
// backend (WidgetConfigValidator) and runtime widget evaluator still accept and
// numerically compare gt/lt for any pre-existing saved condition that used them.
export const VISIBILITY_OPS_SELECTABLE = VISIBILITY_OPS.filter((op) => op !== 'gt' && op !== 'lt');

export const VISIBILITY_OPS_WITHOUT_VALUE = ['is_empty', 'is_not_empty'];

export const VISIBILITY_OP_LABELS: Record<string, string> = {
  eq: 'equals',
  neq: 'does not equal',
  gt: 'is greater than',
  lt: 'is less than',
  contains: 'contains',
  not_contains: 'does not contain',
  is_empty: 'is empty',
  is_not_empty: 'is not empty',
};

export const BUTTON_ACTION_LABELS: Record<string, string> = {
  submit: 'Submit the form',
  open_url: 'Open URL',
  send_message: 'Send message',
  call_tool: 'Call a tool',
  dismiss: 'Close the widget',
};

export const LABEL_FONT_SIZES = ['sm', 'base', 'lg', 'xl'];
export const BUTTON_ALIGNMENTS = ['left', 'center', 'right'];

export const NEW_WIDGET_DEFAULT_TITLE = 'New Widget';

// Every tool kind that renders a widget UI. The Widgets library page lists all
// of these (not just standalone kind:'widget') and the "use widget from library"
// picker offers the same set — a lead / form / button / api_widget design is
// just as reusable a starting point as a standalone widget. Mirrors Chatwoot's
// WIDGET_CAPABLE_KINDS in customTool/templates.js.
export const WIDGET_CAPABLE_KINDS = ['widget', 'api_widget', 'lead', 'form', 'button'] as const;

// The starter config for a brand-new standalone widget.
export const buildStarterWidgetConfig = (
  title: string = NEW_WIDGET_DEFAULT_TITLE,
  content: string = 'Use the AI Builder or Code editor to customize this widget.',
): WidgetConfig => ({
  schema: [],
  layout: [
    {
      type: 'card',
      id: 'starter_card',
      title: title || NEW_WIDGET_DEFAULT_TITLE,
      titleStyle: { fontSize: '20px', fontWeight: '700' },
      children: content ? [{ type: 'text', id: 'starter_text', content }] : [],
    },
  ],
});

type DerivableTool = {
  id?: number | null;
  kind?: string;
  title?: string;
  description?: string | null;
  config?: {
    widget?: WidgetConfig;
    fields?: { key?: string; name?: string; label?: string; type?: string; required?: boolean; placeholder?: string; enabled?: boolean }[];
    buttons?: { label?: string; action?: string; url?: string; message?: string }[];
    title?: string;
    description?: string | null;
  } | null;
};

// The config the builder opens on for a given tool:
//   - if it already has a saved `config.widget` (e.g. assigned from the library),
//     edit that
//   - a `button` tool -> a card of its buttons
//   - a `lead`/`form` tool -> a card with a form of its fields + a Submit button
//   - anything else -> the starter config
// Mirrors Chatwoot's deriveWidgetConfigFromTool so "Edit widget" on a plain
// lead/form/button tool opens on something recognisable, not a blank sample.
export const deriveWidgetConfigFromTool = (tool: DerivableTool | null): WidgetConfig => {
  const widget = tool?.config?.widget;
  if (widget && Array.isArray(widget.schema) && Array.isArray(widget.layout)) return widget;

  const config = tool?.config || {};

  if (tool?.kind === 'button') {
    const children = (config.buttons || [])
      .filter((b) => b.label)
      .map((b, index) => ({
        type: 'button' as const,
        id: `derived_button_${index}`,
        label: b.label as string,
        onClick:
          b.action === 'open_url'
            ? { type: 'navigate' as const, url: b.url || '' }
            : { type: 'send_message' as const, message: b.message || '' },
      }));
    return {
      schema: [],
      layout: [{ type: 'card', id: 'derived_card', title: config.title || tool?.title || '', children }],
    };
  }

  if (tool?.kind === 'lead' || tool?.kind === 'form') {
    const schema = (config.fields || [])
      .filter((f) => (f.key || f.name) && f.label && f.enabled !== false)
      .map((f) => ({
        key: (f.key || f.name) as string,
        label: f.label as string,
        type: (FIELD_TYPES_FOR_WIDGET.includes(f.type || '') ? f.type : 'text') as WidgetConfig['schema'][number]['type'],
        required: f.required === true,
        ...(f.placeholder ? { placeholder: f.placeholder } : {}),
      }));
    const children: WidgetConfig['layout'][number]['children'] = [];
    if (schema.length) {
      children.push({ type: 'form', id: 'derived_form', fields: schema.map((s) => s.key) });
    }
    children.push({ type: 'button', id: 'derived_submit', label: 'Submit', onClick: { type: 'submit' } });
    return {
      schema,
      layout: [{ type: 'card', id: 'derived_card', title: config.title || tool?.title || '', children }],
    };
  }

  const toolTitle = (config.title || tool?.title || '').trim();
  const toolDesc = ((tool as any)?.description || (config as any)?.description || '').trim();
  const initialTitle = toolTitle || NEW_WIDGET_DEFAULT_TITLE;
  const initialContent = toolDesc || 'Use the AI Builder or Code editor to customize this widget.';
  return buildStarterWidgetConfig(initialTitle, initialContent);
};

// When a widget override exists, the Fields section must reflect the widget's
// own schema (not the raw config.fields) so that every edit made in the field
// editor is reflected in the widget preview. Ported from Chatwoot's
// CollectLeadsForm.deriveLeadFieldsFromWidget.
export const deriveLeadFieldsFromWidget = (
  widget: WidgetConfig | null | undefined,
): { key: string; label: string; type: string; required: boolean; enabled: boolean; placeholder?: string }[] => {
  if (!widget?.schema?.length) return [];
  return widget.schema.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type || 'text',
    required: f.required === true,
    enabled: true,
    placeholder: f.placeholder || '',
  }));
};

// Same as above but for form-kind fields (no enabled toggle).
export const deriveFormFieldsFromWidget = (
  widget: WidgetConfig | null | undefined,
): { key: string; label: string; type: string; required: boolean; placeholder?: string }[] => {
  if (!widget?.schema?.length) return [];
  return widget.schema.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type || 'text',
    required: f.required === true,
    placeholder: f.placeholder || '',
  }));
};

// A "state" is a layout node carrying its own `visibleWhen`; a "function" is a
// button whose onClick does something other than submit. Recursive, so nested
// cards/forms count too. Ported from WidgetSection.vue.
const walkLayout = (nodes: WidgetConfig['layout'] | undefined, score: (n: WidgetConfig['layout'][number]) => number): number =>
  (nodes || []).reduce(
    (count, node) => count + score(node) + walkLayout(node.children as WidgetConfig['layout'] | undefined, score),
    0,
  );

export const countWidgetStates = (layout: WidgetConfig['layout'] | undefined): number =>
  walkLayout(layout, (n) => (n.visibleWhen ? 1 : 0));

export const countWidgetFunctions = (layout: WidgetConfig['layout'] | undefined): number =>
  walkLayout(layout, (n) => (n.onClick && n.onClick.type !== 'submit' ? 1 : 0));
