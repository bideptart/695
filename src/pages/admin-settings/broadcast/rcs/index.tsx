import { useLocation, useNavigate } from 'react-router-dom';
import BroadcastSecondarySidebar, { type RcsBroadcastSection } from './broadcast-secondary-sidebar';
import SendRcsView from './send-rcs-view';
import RegisterBrandTab from './register-brand-tab';
import ScheduleTab from './schedule-tab';
import DeliveryTab from './delivery-tab';
import RcsTemplates from '@/pages/admin-settings/templates/rcs';

// One unified "RCS" screen — matches Floatchat-web-app's own left sidebar
// (a single "RCS" nav entry) and its own Broadcasting > RCS secondary
// sidebar exactly (Send RCS / Register Brand / RCS Templates / Delivery
// Reports / Scheduled — see admin-settings/sidebar/index.tsx). No
// page-level header bar of its own: the secondary sidebar carries the
// "RCS" label, and each section supplies its own in-content heading via
// BroadcastPage (see ../shared/broadcast-page.tsx), all five sharing one
// content pane so their padding/scroll behavior can't drift apart again.
//
// The active section is driven by the URL (router/index.tsx's
// `broadcasting/*` routes), not internal state — a page refresh used to
// always land back on Send RCS since nothing persisted which tab you were
// on. `channel=rcs` is carried on the four routes named generically for
// other channels to reuse later; Register Brand has none since it has no
// multi-channel equivalent.
const SECTION_TO_PATH: Record<RcsBroadcastSection, string> = {
  send: '/admin-settings/broadcasting/send-sms?channel=rcs',
  brands: '/admin-settings/broadcasting/rcs-brands',
  templates: '/admin-settings/broadcasting/templates?channel=rcs',
  delivery: '/admin-settings/broadcasting/delivery?channel=rcs',
  scheduled: '/admin-settings/broadcasting/schedule?channel=rcs',
};

const PATH_TO_SECTION: Record<string, RcsBroadcastSection> = {
  '/admin-settings/broadcasting/send-sms': 'send',
  '/admin-settings/broadcasting/rcs-brands': 'brands',
  '/admin-settings/broadcasting/templates': 'templates',
  '/admin-settings/broadcasting/delivery': 'delivery',
  '/admin-settings/broadcasting/schedule': 'scheduled',
};

const RcsBroadcast = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const section = PATH_TO_SECTION[location.pathname] || 'send';
  const goTo = (next: RcsBroadcastSection) => navigate(SECTION_TO_PATH[next]);

  return (
    <section className="w-full h-full flex overflow-hidden bg-gray-200/15 dark:bg-muted/15">
      <BroadcastSecondarySidebar active={section} onChange={goTo} />
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {section === 'send' && <SendRcsView onOpenBrands={() => goTo('brands')} />}
        {section === 'brands' && <RegisterBrandTab />}
        {section === 'templates' && <RcsTemplates />}
        {section === 'delivery' && <DeliveryTab />}
        {section === 'scheduled' && <ScheduleTab onScheduleBroadcast={() => goTo('send')} />}
      </div>
    </section>
  );
};

export default RcsBroadcast;
