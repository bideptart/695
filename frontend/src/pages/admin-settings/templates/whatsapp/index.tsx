import { useLocation, useNavigate } from 'react-router-dom';
import { Icon, IconName } from '@/assets/icons/icon';
import SendWhatsapp from './broadcast/send-whatsapp';
import DeliveryReports from './broadcast/delivery-reports';
import ManageNumbers from './broadcast/manage-numbers';
import ScheduledBroadcasts from './broadcast/scheduled-broadcasts';
import TemplatesView from './templates-view';

/* The WhatsApp page, laid out like the Floatchat app's Broadcasting section:
 * one page, a channel sub-nav on the left — Compose / Account / Templates /
 * Reports — and the active view beside it. Templates is the original
 * template manager, unchanged; the other views are the broadcast pipeline.
 * Manage Numbers lists the registered senders inline (like the reference's
 * Account screen); actual registration hands off to the channel wizard.
 *
 * The active section is driven by the URL (router/index.tsx's
 * `templates/whatsapp/*` routes), matching RCS Broadcasting — a page
 * refresh used to always land back on WhatsApp Templates since nothing
 * persisted which tab you were on. */

type ViewKey = 'send' | 'numbers' | 'templates' | 'delivery' | 'scheduled';
type NavKey = ViewKey;

const BASE = '/admin-settings/templates/whatsapp';

const SECTION_TO_PATH: Record<ViewKey, string> = {
  send: `${BASE}/send`,
  numbers: `${BASE}/numbers`,
  templates: `${BASE}/templates`,
  delivery: `${BASE}/delivery`,
  scheduled: `${BASE}/scheduled`,
};

const PATH_TO_SECTION: Record<string, ViewKey> = {
  [`${BASE}/send`]: 'send',
  [`${BASE}/numbers`]: 'numbers',
  [`${BASE}/templates`]: 'templates',
  [`${BASE}/delivery`]: 'delivery',
  [`${BASE}/scheduled`]: 'scheduled',
};

const NAV_SECTIONS: { heading: string; items: { key: NavKey; label: string; icon: IconName }[] }[] = [
  { heading: 'COMPOSE', items: [{ key: 'send', label: 'Send WhatsApp', icon: 'Send' }] },
  {
    heading: 'ACCOUNT',
    items: [{ key: 'numbers', label: 'Manage Numbers', icon: 'CallOutgoing' }],
  },
  {
    heading: 'TEMPLATES',
    items: [{ key: 'templates', label: 'WhatsApp Templates', icon: 'MessageStrokIcon' }],
  },
  {
    heading: 'REPORTS',
    items: [
      { key: 'delivery', label: 'Delivery Reports', icon: 'Eye' },
      { key: 'scheduled', label: 'Scheduled', icon: 'CalendarIcon' },
    ],
  },
];

const WhatsappPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const view = PATH_TO_SECTION[location.pathname] || 'send';
  const goTo = (next: ViewKey) => navigate(SECTION_TO_PATH[next]);

  return (
    <section className="w-full h-full flex overflow-hidden bg-gray-200/15 dark:bg-muted/15">
      <aside className="w-56 shrink-0 border-r border-gray-200 dark:border-border bg-white dark:bg-card h-full overflow-y-auto p-4 flex flex-col gap-5">
        <p className="text-gray-900 dark:text-foreground font-semibold text-base">WhatsApp</p>
        {NAV_SECTIONS.map((section) => (
          <div key={section.heading} className="flex flex-col gap-1">
            <p className="text-[11px] font-semibold tracking-wider text-gray-400 dark:text-muted-foreground px-2">
              {section.heading}
            </p>
            {section.items.map((item) => {
              const active = view === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => goTo(item.key)}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-left transition-colors ${
                    active
                      ? 'bg-gray-100 dark:bg-muted text-gray-900 dark:text-foreground font-medium'
                      : 'text-gray-600 dark:text-muted-foreground hover:bg-gray-50 dark:hover:bg-muted/50'
                  }`}
                >
                  <Icon name={item.icon} className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        ))}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {view === 'send' && <SendWhatsapp onSent={() => goTo('delivery')} />}
        {view === 'numbers' && <ManageNumbers />}
        {view === 'templates' && <TemplatesView />}
        {view === 'delivery' && <DeliveryReports />}
        {view === 'scheduled' && <ScheduledBroadcasts />}
      </div>
    </section>
  );
};

export default WhatsappPage;
