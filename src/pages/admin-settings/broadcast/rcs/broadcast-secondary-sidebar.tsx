import { Icon, type IconName } from '@/assets/icons/icon';

export type RcsBroadcastSection = 'send' | 'brands' | 'templates' | 'delivery' | 'scheduled';

interface ISidebarItem {
  key: RcsBroadcastSection;
  label: string;
  icon: IconName;
}

// Exact match to Floatchat-web-app's own Broadcasting > RCS secondary
// sidebar (COMPOSE: Send RCS / ACCOUNT: Register Brand / TEMPLATES: RCS
// Templates / REPORTS: Delivery Reports, Scheduled) — one "RCS" nav entry
// for the whole area (admin-settings/sidebar/index.tsx), nothing added
// beyond what the reference has. "Register Brand" opens this screen's own
// 'brands' list (the reference's own brand list page); "RCS Templates"
// renders the already-built Templates manager as this screen's own
// 'templates' section — neither is a second top-level page.
const COMPOSE_ITEMS: ISidebarItem[] = [{ key: 'send', label: 'Send RCS', icon: 'Plus' }];
const ACCOUNT_ITEMS: ISidebarItem[] = [{ key: 'brands', label: 'Register Brand', icon: 'CheckCircle' }];
const TEMPLATE_ITEMS: ISidebarItem[] = [{ key: 'templates', label: 'RCS Templates', icon: 'Templates' }];
const REPORT_ITEMS: ISidebarItem[] = [
  { key: 'delivery', label: 'Delivery Reports', icon: 'AnalyticsIcon' },
  { key: 'scheduled', label: 'Scheduled', icon: 'CalendarIcon' },
];

interface IProps {
  active: RcsBroadcastSection;
  onChange: (section: RcsBroadcastSection) => void;
}

const GroupLabel = ({ text }: { text: string }) => (
  <p className="px-3 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{text}</p>
);

const BroadcastSecondarySidebar = ({ active, onChange }: IProps) => {
  const itemClass = (isActive: boolean) =>
    `w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-left transition-colors ${
      isActive
        ? 'bg-gray-100 dark:bg-muted text-gray-900 dark:text-foreground font-medium'
        : 'text-gray-600 dark:text-muted-foreground hover:bg-gray-50 dark:hover:bg-muted/50'
    }`;

  return (
    <div className="w-56 shrink-0 border-r border-gray-200 dark:border-border h-full overflow-y-auto py-1 bg-white dark:bg-card">
      <p className="px-3 pt-3 pb-1 text-base font-semibold text-gray-900 dark:text-foreground">RCS</p>
      <GroupLabel text="Compose" />
      {COMPOSE_ITEMS.map((item) => (
        <button key={item.key} type="button" className={itemClass(active === item.key)} onClick={() => onChange(item.key)}>
          <Icon name={item.icon} className="w-4 h-4" />
          {item.label}
        </button>
      ))}

      <GroupLabel text="Account" />
      {ACCOUNT_ITEMS.map((item) => (
        <button key={item.key} type="button" className={itemClass(active === item.key)} onClick={() => onChange(item.key)}>
          <Icon name={item.icon} className="w-4 h-4" />
          {item.label}
        </button>
      ))}

      <GroupLabel text="Templates" />
      {TEMPLATE_ITEMS.map((item) => (
        <button key={item.key} type="button" className={itemClass(active === item.key)} onClick={() => onChange(item.key)}>
          <Icon name={item.icon} className="w-4 h-4" />
          {item.label}
        </button>
      ))}

      <GroupLabel text="Reports" />
      {REPORT_ITEMS.map((item) => (
        <button key={item.key} type="button" className={itemClass(active === item.key)} onClick={() => onChange(item.key)}>
          <Icon name={item.icon} className="w-4 h-4" />
          {item.label}
        </button>
      ))}
    </div>
  );
};

export default BroadcastSecondarySidebar;
