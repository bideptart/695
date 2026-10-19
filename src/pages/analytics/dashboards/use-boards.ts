import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID } from '../nav';
import { useAnalyticsStore, type Dashboard } from '../shared/analytics-store';
import { defaultDashboards } from './defaults';
import { SECTION_TEXT, WIDGET_BY_ID, type WidgetDef } from './widgets';

export type Block = { title: string; why: string } | null;

/**
 * Why a widget is locked for this person, or null when they may see it. A
 * locked widget stays on the board as a tile that says why, so a board built
 * by one role is never silently emptied for another.
 */
export const useBlock = () => {
  const { levelOf, productOn, reach } = useAnalyticsAccess();
  return (def: WidgetDef): Block => {
    const item = ITEM_BY_ID[def.item];
    if (!item) return { title: 'Not available', why: 'The page this comes from is not available.' };
    if (!productOn(item.product))
      return { title: 'Not in your plan', why: `${SECTION_TEXT[def.section].label} is not part of your company’s plan.` };
    if (item.planned) return { title: 'Not available yet', why: `${item.label} is not in this release.` };
    if (def.only === 'self' && reach !== 'self')
      return { title: 'Personal widget', why: 'It shows the viewer’s own figures, so it works only for people who see only their own.' };
    const level = levelOf(item);
    if (level === 'none') return { title: 'Not available to you', why: `Your role does not include ${item.label}.` };
    if (def.broad && level === 'own')
      return { title: 'Not available to you', why: 'It shows other people’s figures, and your role sees only its own.' };
    return null;
  };
};

/** The person's boards: their saved ones, or the ready-made ones their access allows. */
export const useBoards = () => {
  const store = useAnalyticsStore();
  const { reach } = useAnalyticsAccess();
  const blockOf = useBlock();
  const defaults: Dashboard[] = defaultDashboards(reach)
    .map((d) => ({ ...d, widgets: d.widgets.filter((x) => WIDGET_BY_ID[x.id] && !blockOf(WIDGET_BY_ID[x.id])) }))
    .filter((d) => d.widgets.length > 0);
  return {
    store,
    blockOf,
    defaults,
    /** True once the person has saved boards of their own. */
    saved: store.dashboards !== undefined,
    /* Boards saved before Workforce existed get its ready-made boards beside them; the saved ones are untouched. */
    list: store.dashboards
      ? store.dashboards.some((d) => d.section === 'wfm')
        ? store.dashboards
        : [...store.dashboards, ...defaults.filter((d) => d.section === 'wfm')]
      : defaults,
  };
};
