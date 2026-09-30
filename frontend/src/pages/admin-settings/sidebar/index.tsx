import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import { COMPANY_RULES_PATH } from '@/pages/admin-settings/company/company-sections';
import { ABSOLUTE, BILLING_SECTIONS } from '@/pages/admin-settings/billing/billing-sections';

export const canShowItem = (item: any, isAdmin: boolean) => {
  if ('visible' in item && item.visible !== true) return false;

  if (isAdmin) return true;

  return true;
};

export const adminSettingArr = (features: any, IS_ADMIN: boolean) =>
  [
    {
      title: 'Captain',
      type: 'accordion',
      value: 'captain',
      icon: 'UserCircleIcon',
      visible: true,
      enabled: true,
      children: [
        { title: 'Playground', icon: 'PlayCircle', path: '/admin-settings/captain/playground' },
        { title: 'Assistants', icon: 'AIChatIcon', path: '/admin-settings/captain/assistants' },
        { title: 'Documents', icon: 'DocumentAdd', path: '/admin-settings/captain/documents' },
        { title: 'FAQs', icon: 'QuestionIcon', path: '/admin-settings/captain/faqs' },
        { title: 'Scenarios', icon: 'PlayDottedCircle', path: '/admin-settings/captain/scenarios' },
        { title: 'Actions', icon: 'WebhookIcon', path: '/admin-settings/captain/actions' },
        { title: 'Widgets', icon: 'Grid', path: '/admin-settings/captain/widgets' },
        { title: 'Activity', icon: 'AnalyticsIcon', path: '/admin-settings/captain/submissions' },
        { title: 'Inboxes', icon: 'InboxIcon', path: '/admin-settings/captain/inboxes' },
        { title: 'AI Voice Calls', icon: 'Mic', path: '/admin-settings/captain/voice-calls' },
        { title: 'Conversations', icon: 'MessageLine', path: '/admin-settings/captain/conversations' },
        { title: 'Settings', icon: 'SettingsIcon', path: '/admin-settings/captain/settings' },
      ],
    },
    {
      /* Moved here from the Activity rail — this is where inboxes/channels
         (WhatsApp, SMS, Email, Telegram, RCS, Website, Facebook, Instagram)
         are configured, so it belongs beside the rest of Admin's setup
         screens rather than in the everyday work rail. Accordion, shaped
         like Numbers below, rather than one flat link: "All Inboxes" is
         what you land on to see what's connected, "New Inbox" is the one
         thing people come here to do that isn't already on that screen.
         Both children still point at the existing `/channels` page and
         wizard rather than a path nested under `/admin-settings` —
         Instagram's and the email providers' OAuth redirect_uri are
         registered against `/channels/inboxes/new/...` in
         Meta's/Google's/Microsoft's app dashboards (see
         lib/channels/instagram-oauth.ts and lib/channels/email-oauth.ts),
         so moving the route itself would break those logins until someone
         also updated that external config. An inbox's own settings screen
         (`/channels/inboxes/:id/settings`) is a detail route off "All
         Inboxes" — like the detail routes elsewhere in this nav, it doesn't
         force a child tile to light up, it just doesn't collapse the
         section (matchesChildItem below prefix-matches `child.path`, so the
         accordion itself still opens). Same feature gate the old Activity
         nav item used, now per child so a plan without Channels shows both
         rows locked instead of hiding the whole section. */
      key: 'admin-settings.channels',
      id: 'channels',
      title: 'Channels',
      type: 'accordion',
      value: 'channels',
      icon: 'WebChat',
      // Channels is free on every plan -- always visible/enabled.
      visible: true,
      children: [
        {
          title: 'All Inboxes',
          path: '/channels',
          icon: 'InboxIcon',
          enabled: true,
        },
        {
          /* extraActiveTab keeps this row lit through every wizard step
             (channel picker, provider sub-steps, OAuth callbacks like
             new/instagram), not just its own first screen. */
          title: 'New Inbox',
          path: '/channels/inboxes/new',
          icon: 'PlusIcon',
          extraActiveTab: ['/channels/inboxes/new'],
          enabled: true,
        },
      ],
    },
    {
      /* Team creation/assignment -- its own top-level Admin section, a
         sibling of Channels rather than nested under it (build request:
         "move it out of channels and create separate option like
         channels, where we list and add teams" -- an earlier pass had
         nested it as a Channels child, which the "under channels"
         wording of the original request suggested, but this shape is
         what was actually wanted). Shaped exactly like the Channels
         accordion right above: "All Teams" is what you land on, "New
         Team" is the one thing people come here to do that isn't already
         on that screen. See router/index.tsx's top-level `teams` route
         and pages/teams/index.tsx. Same feature gate as Channels --
         Teams is inbox-api-backed the same way Inboxes is, and there's
         no separate plan-features key for it yet. */
      key: 'admin-settings.teams',
      id: 'teams',
      title: 'Teams',
      type: 'accordion',
      value: 'teams',
      icon: 'UsersIcon',
      // Teams is free on every plan -- always visible/enabled.
      visible: true,
      children: [
        {
          title: 'All Teams',
          path: '/teams',
          icon: 'UsersIcon',
          enabled: true,
        },
        {
          /* extraActiveTab keeps this row lit through the create/edit/
             member-picker sub-routes (new, :teamId/edit, :teamId/members),
             same pattern as Channels' "New Inbox" row. */
          title: 'New Team',
          path: '/teams/new',
          icon: 'PlusIcon',
          extraActiveTab: ['/teams/new'],
          enabled: true,
        },
      ],
    },
    {
      /* Company-wide phone rules used to sit under Phone System, so an admin
         looking for company settings found a name and a list of locations and
         concluded there were none. Established systems keep organisation
         policy on the company screen; this puts it there. */
      title: 'Company',
      type: 'accordion',
      value: 'company-info',
      icon: 'CompayIcon',
      enabled: true,
      visible: Boolean(features?.plan_features?.account_setting?.access?.SITE?.action?.view),
      children: [
        {
          title: 'Company & Locations',
          path: '/admin-settings/company',
          icon: 'CompayIcon',
          enabled: true,
          visible: Boolean(features?.plan_features?.account_setting?.access?.SITE?.action?.view),
        },
        {
          title: 'Company Rules',
          path: COMPANY_RULES_PATH,
          icon: 'SettingsIcon',
          enabled: true,
          visible: Boolean(features?.plan_features?.account_setting?.access?.SITE?.action?.view),
        },
      ].filter(Boolean),
    },
    {
      /* Named for whose settings these are. "Settings" alone sat ambiguously
         next to the company-wide screens; these are the signed-in person's own
         profile, phone, notifications and security. */
      title: 'My Account',
      type: 'accordion',
      value: 'account',
      icon: 'UserCircleIcon',
      visible: true,
      enabled: true,
      children: [
        { title: 'Profile', icon: 'ExtensionIcon', path: '/admin-settings/account/profile' },
        { title: 'Preferences', icon: 'SettingIcon', path: '/admin-settings/account/preferences' },
        { title: 'My Phone', icon: 'PhoneIcon', path: '/admin-settings/account/phone' },
        {
          title: 'Notifications',
          icon: 'NotificationIcon',
          path: '/admin-settings/account/notifications',
        },
        {
          title: 'Greetings',
          icon: 'GreetingIcon',
          path: '/admin-settings/account/greetings',
        },
        { title: 'Media Files', icon: 'MediaIcon', path: '/admin-settings/account/media' },
        {
          title: 'Security & Privacy',
          icon: 'ShieldIcon',
          path: '/admin-settings/account/security',
        },
      ].filter(Boolean),
    },
    {
      title: 'People',
      type: 'accordion',
      value: 'users',
      icon: 'UserCircleIcon',
      visible:
        IS_ADMIN || Boolean(features?.plan_features?.account_setting?.access?.USER?.action?.view),
      enabled: true,
      children: [
        {
          title: 'People',
          icon: 'ExtensionIcon',
          path: '/admin-settings/people',
        },
        /* Access is one decision made in four steps, so the four screens are
           listed in the order they should be used rather than alphabetically or
           in the order they happened to be built. The reference table sits last:
           it explains the model but decides nothing. */
        {
          /* Step 1 — the front door, and the only screen that says what order
             the rest go in. */
          title: 'How access works',
          icon: 'LockFilled',
          path: '/admin-settings/access-control',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        {
          /* Step 2 — what a role can do. */
          title: 'Roles',
          icon: 'RoleIcon',
          path: '/admin-settings/roles',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        /* Admin scope is not listed. It is a working screen -- a real form with a
           real save -- but nothing reads what it saves: `canActOn` in
           src/lib/admin-scope.ts is not called anywhere in the product, so an
           administrator scoped to one location can still edit every other. The
           screen says so itself, and being honest about it is right, but a
           navigation entry is a claim that a thing is available. The route and
           the code stay; put this back the day canActOn is wired into the
           permission checks. */
        {
          /* Step 4 — what a role should hold, as opposed to what one happens
             to hold, and what a brand-new person starts on. */
          title: 'Default permissions',
          icon: 'RoleIcon',
          path: '/admin-settings/default-permissions',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        {
          /* The reference table. Every capability against every kind of person. */
          title: 'What each role can do',
          icon: 'RoleIcon',
          path: '/admin-settings/capability-matrix',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
      ].filter(Boolean),
    },
    {
      title: 'Numbers',
      type: 'accordion',
      value: 'numbers',
      icon: 'HashIcon',
      enabled: true,
      visible: Boolean(features?.plan_features?.virtual_numbers?.action?.view),
      children: [
        /* Labels are the page titles verbatim. The nav used to say "All Number",
           "Number In Use", "Unused Number" while the screens they open are
           titled "All numbers", "Numbers in use", "Unused numbers" — a
           singular/plural and word-order mismatch that made the nav read as a
           different set of screens than the ones it leads to. */
        {
          title: 'All numbers',
          path: '/admin-settings/numbers/all',
          icon: 'AllNumberIcon',
        },
        {
          title: 'Identities & addresses',
          path: '/admin-settings/numbers/identities',
          icon: 'AllNumberIcon',
          extraActiveTab: ['addresses', 'verifications'],
        },
        {
          title: 'Numbers in use',
          path: '/admin-settings/numbers/in-use',
          icon: 'TickCircleIcon',
        },
        {
          /* The same numbers read from the line's side rather than the
             number's, which is how an admin asks the question. */
          title: 'Numbers by line',
          path: '/admin-settings/numbers/by-line',
          icon: 'AllNumberIcon',
        },
        {
          title: 'Unused numbers',
          path: '/admin-settings/numbers/inventory',
          icon: 'InventoryIcon',
        },
        {
          title: 'Released numbers',
          path: '/admin-settings/numbers/released',
          icon: 'HashIcon',
          enabled: true,
          visible: Boolean(features?.plan_features?.virtual_numbers?.action?.view),
        },
        {
          title: 'Call Coverage',
          path: '/admin-settings/numbers/coverage',
          icon: 'TickCircleIcon',
        },
      ].filter(Boolean),
    },
    {
      title: 'Phone System',
      type: 'accordion',
      value: 'phone',
      icon: 'PhoneSystemIcon',
      enabled:
        Boolean(features?.plan_features?.phone_system_action?.IS_SHOW) &&
        (Boolean(features?.plan_features?.phone_system_action?.access?.IVR) ||
          Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT) ||
          Boolean(features?.plan_features?.phone_system_action?.access?.QUEUE)),

      visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
      children: [
        {
          title: 'Call Queues',
          path: '/admin-settings/phone/queues',
          icon: 'CallQueue',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.QUEUE),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          /* A department is a group calls route to, so it belongs beside the
             other routing groups rather than under People. */
          title: 'Departments',
          path: '/admin-settings/phone/departments',
          icon: 'DepartmentIcon1',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          title: 'IVR Menus',
          path: '/admin-settings/phone/ivr',
          icon: 'PhoneCallingLine',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.IVR),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
      ].filter(Boolean),
    },
    {
      title: 'AI Tools',
      type: 'accordion',
      value: 'knowledge',
      icon: 'AIBrainIcon',
      enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
      visible:
        Boolean(features?.plan_features?.ai?.action?.agent?.view) ||
        Boolean(features?.plan_features?.ai?.action?.knowledge_base?.view),
      children: [
        {
          title: 'AI Receptionists',
          path: '/admin-settings/knowledge/ai-receptionist',
          icon: 'RiChatVoiceLine',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
        {
          title: 'Chat Agents',
          path: '/admin-settings/knowledge/ai-agent',
          icon: 'UsersGroupLine',
          extraActiveTab: ['create-agent', 'configure-ai-agent', 'browse-templates'],
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.action?.agent?.view),
        },
        {
          title: 'Playground',
          path: '/admin-settings/knowledge/playground',
          icon: 'Play',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
        {
          title: 'Domain',
          path: '/admin-settings/knowledge/domain',
          icon: 'GlobeIcon',
          visible: false,
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
        {
          title: 'Sessions',
          path: '/admin-settings/knowledge/ai-bot-session',
          icon: 'AIChatIcon',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },

        {
          title: 'Settings',
          path: '/admin-settings/knowledge/ai-settings',
          icon: 'SettingsIcon',
          enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
          visible: Boolean(features?.plan_features?.ai?.IS_SHOW),
        },
      ].filter(Boolean),
    },
    {
      key: 'admin-settings.integration',
      id: 'integration',
      title: 'Integration',
      type: 'accordion',
      value: 'integration',
      icon: 'IntegrationIcon',
      visible: Boolean(features?.plan_features?.integration?.action?.view),
      enabled: Boolean(features?.plan_features?.integration?.IS_SHOW),
      /* All four screens listed flat. The original nav nested Zapier, General
         Settings and Manage Webhook one level deeper under "Data & Reporting",
         but this nav is two levels only — collapsing them to a single link left
         Zapier and Manage Webhook with no way in. */
      children: [
        { title: 'CRM', icon: 'IntegrationIcon', path: '/admin-settings/integration/crm' },
        {
          title: 'General Settings',
          icon: 'SettingIcon',
          path: '/admin-settings/integration/data-reporting/general-settings',
        },
        {
          title: 'Zapier',
          icon: 'IntegrationIcon',
          path: '/admin-settings/integration/data-reporting/zapier',
        },
        {
          title: 'Manage Webhook',
          icon: 'AnalyticsIcon',
          path: '/admin-settings/integration/data-reporting/manage-webhook',
        },
      ],
    },
    {
      key: 'admin-settings.social_media_channels',
      id: 'social_media_channels',
      title: 'Social Media Channels',
      path: '/admin-settings/social-media-channels',
      icon: 'ShareIcon',
      enabled: Boolean(features?.plan_features?.omni_channel?.IS_SHOW),
      visible: Boolean(features?.plan_features?.omni_channel?.action?.view),
    },

    {
      key: 'admin-settings.canned_messages',
      id: 'canned_messages',
      title: 'Canned Messages',
      path: '/admin-settings/canned-responses',
      icon: 'ChatLine',
      enabled: true,
      visible: true,
      isSmall: true,
    },
    {
      key: 'admin-settings.template',
      id: 'templates',
      title: 'Templates',
      icon: 'Templates',
      type: 'accordion',
      value: 'template',
      children: [
        {
          key: 'admin-settings.template.user_settings',
          id: 'user_settings',
          title: 'User Settings',
          path: '/admin-settings/templates/user-settings',
          icon: 'SettingsUserIcon2',
        },
        {
          key: 'admin-settings.template.call_handling',
          id: 'call_handling',
          title: 'Call Handling',
          path: '/admin-settings/templates/call-handling',
          icon: 'PersonSupport',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
      ],
    },
    {
      key: 'admin-settings.broadcasting',
      id: 'broadcasting',
      title: 'Broadcasting',
      icon: 'SoundWave',
      type: 'accordion',
      value: 'broadcasting',
      children: [
        {
          key: 'admin-settings.broadcasting.sms',
          id: 'broadcasting_sms',
          title: 'SMS',
          path: '/admin-settings/templates/sms',
          icon: 'SMSLogIcon',
          /* SMS is a workspace with its own rail, so the URL is always one level
             deeper than the link (/sms redirects to /sms/compose). Without this
             the tile would unhighlight the moment it is clicked. */
          extraActiveTab: ['/admin-settings/templates/sms'],
        },
        {
          key: 'admin-settings.broadcasting.whatsapp',
          id: 'broadcasting_whatsapp',
          title: 'WhatsApp',
          icon: 'WhatsappIcon',
          path: '/admin-settings/templates/whatsapp/send',
          extraActiveTab: [
            '/admin-settings/templates/whatsapp/templates',
            '/admin-settings/templates/whatsapp/numbers',
            '/admin-settings/templates/whatsapp/delivery',
            '/admin-settings/templates/whatsapp/scheduled',
          ],
        },
        {
          // Single nav entry for the whole RCS Broadcasting area — matches
          // Floatchat-web-app's own left sidebar (one "RCS" item, not a
          // separate "RCS Templates" + "RCS Broadcast" pair). The page
          // behind this path renders its own secondary sidebar (Send RCS /
          // All Broadcasts / Register Brand / RCS Templates / Delivery
          // Reports / Scheduled / Contact Lists) — RCS Templates included,
          // not a second top-level entry for it.
          key: 'admin-settings.broadcasting.rcs',
          id: 'broadcasting_rcs',
          title: 'RCS',
          icon: 'MessageStrokIcon',
          path: '/admin-settings/broadcasting/send-sms',
          extraActiveTab: [
            '/admin-settings/broadcasting/rcs-brands',
            '/admin-settings/broadcasting/templates',
            '/admin-settings/broadcasting/delivery',
            '/admin-settings/broadcasting/schedule',
            '/admin-settings/broadcast/rcs',
          ],
        },
        {
          key: 'admin-settings.broadcasting.email',
          id: 'broadcasting_email',
          title: 'Email',
          icon: 'MailIcon',
          path: '/admin-settings/templates/email/send',
          extraActiveTab: ['/admin-settings/templates/email'],
        },
        {
          // Cascade Broadcasting — a campaign that tries an ordered list of
          // the channels above per recipient, falling back to the next one
          // on failure/timeout. One nav entry for the whole area, same
          // "single page with its own secondary sidebar" shape as RCS above.
          key: 'admin-settings.broadcasting.cascade',
          id: 'broadcasting_cascade',
          title: 'Cascade',
          icon: 'ArrowRightUp',
          path: '/admin-settings/broadcast/cascade',
        },
      ],
    },
    {
      key: 'admin-settings.calling_rates',
      id: 'calling_rates',
      title: 'SMS/Calling Rates',
      icon: 'DollarSignCircle',
      type: 'accordion',
      value: 'call-rates',
      enabled: Boolean(features?.plan_features?.calling_rates?.IS_SHOW),
      visible: Boolean(features?.plan_features?.calling_rates?.action?.view),
      children: [
        {
          key: 'admin-settings.calling_rates.outbound_rates',
          id: 'outbound_rates',
          title: 'Rate Details',
          path: '/admin-settings/calling-rates/outbound-rates',
          icon: 'CallOutgoing',
        },
        {
          /* The whole price list, rather than one country at a time. */
          key: 'admin-settings.calling_rates.destinations',
          id: 'destinations',
          title: 'Destinations',
          path: '/admin-settings/calling-rates/destinations',
          icon: 'CallOutgoing',
        },
      ].filter(Boolean),
    },
    {
      /* Billing's pages come from one shared list, so this menu and the router
         cannot drift apart. Admin-only, because who may look at the company's
         money is a question about the person, not about which calling features
         the company has bought. */
      title: 'Billing',
      type: 'accordion',
      value: 'billing',
      icon: 'Billing',
      enabled: Boolean(IS_ADMIN),
      visible: Boolean(IS_ADMIN),
      children: BILLING_SECTIONS.map((section) => ({
        title: section.label,
        path: ABSOLUTE(section),
        icon: section.icon,
      })),
    },
    {
      key: 'admin-settings.compliance',
      id: 'compliance',
      title: '10DLC Compliance',
      icon: 'FileCheckIcon',
      type: 'accordion',
      value: 'compliance',
      enabled: Boolean(IS_ADMIN),
      visible: Boolean(IS_ADMIN),
      children: [
        {
          key: 'admin-settings.compliance.10DLCBrands',
          id: '10DLCBrands',
          title: 'Brands',
          path: '/admin-settings/compliance/brands',
          icon: 'BoxBrandsIcon',
        },
        {
          key: 'admin-settings.compliance.10DLCCompaigns',
          id: '10DLCCompaigns',
          /* SMS campaign registration, not the outbound dialer. Bare
             "Campaigns" collided with the dialer entry above. */
          title: 'SMS Campaigns',
          path: '/admin-settings/compliance/brands/campaigns',
          icon: 'DepartmentIcon',
        },
        {
          key: 'admin-settings.compliance.reseller',
          id: '10DLCReseller',
          title: 'Reseller',
          path: '/admin-settings/compliance/brands/reseller',
          icon: 'DepartmentIcon',
        },
      ].filter(Boolean),
    },
  ]
    ?.filter(Boolean)
    ?.filter((item) => {
      if ((item as any)?.visible === false) return false;
      if (IS_ADMIN) return true;
      return item?.visible !== false;
    });

const Sidebar = () => {
  const [manualActiveItem, setManualActiveItem] = useState<{
    pathname: string;
    value: string;
  } | null>(null);
  const [mobileExpandedItem, setMobileExpandedItem] = useState<{
    pathname: string;
    value: string;
  } | null>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user = {} } = useUser();
  const { features } = useCompanyFeatures();
  const IS_ADMIN = user?.user_info?.role === 'ADMIN';
  const settingsItems = useMemo(() => adminSettingArr(features, IS_ADMIN), [features, IS_ADMIN]);

  /* Admin has ~35 screens; typing beats opening sections one by one. A section
     matches if its own name matches, or any screen inside it does — and when it
     matches by a child, only the matching children are listed. */
  const [navSearch, setNavSearch] = useState('');
  const searchedItems = useMemo(() => {
    const needle = navSearch.trim().toLowerCase();
    if (!needle) return settingsItems;
    return settingsItems
      .map((item: any) => {
        const selfMatches = String(item?.title || '')
          .toLowerCase()
          .includes(needle);
        const matchedChildren = (item?.children || []).filter((child: any) =>
          String(child?.title || '')
            .toLowerCase()
            .includes(needle),
        );
        if (selfMatches) return item;
        if (matchedChildren.length) return { ...item, children: matchedChildren };
        return null;
      })
      .filter(Boolean);
  }, [settingsItems, navSearch]);
  const matchesChildItem = (child: any) =>
    (child?.path ? pathname?.startsWith(child.path) : false) ||
    child?.extraActiveTab?.some((segment: string) => pathname?.includes(segment));
  const matchesTopLevelItem = (item: any) =>
    (item?.path ? pathname?.startsWith(item.path) : false) ||
    item?.children?.some((child: any) => matchesChildItem(child));

  const activeItem = useMemo(() => {
    if (!pathname) return '';
    const matchedParent = settingsItems?.find((item: any) => matchesTopLevelItem(item));
    return matchedParent?.value || '';
  }, [pathname, settingsItems]);

  const hasManualActiveItem = manualActiveItem?.pathname === pathname;
  const hasMobileExpandedItem = mobileExpandedItem?.pathname === pathname;
  const openAccordionItem = hasManualActiveItem ? manualActiveItem.value : activeItem;
  const responsiveExpandedItem = hasMobileExpandedItem ? mobileExpandedItem.value : activeItem;

  useEffect(() => {
    const runResize = () => window.dispatchEvent(new Event('resize'));
    const frameId = window.requestAnimationFrame(runResize);
    const timeoutId = window.setTimeout(runResize, 180);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timeoutId);
    };
  }, [responsiveExpandedItem, pathname]);

  const activeResponsiveItem = settingsItems?.find(
    (item: any) => item?.value === responsiveExpandedItem,
  );
  const activeResponsiveChildren =
    activeResponsiveItem?.type === 'accordion'
      ? (activeResponsiveItem?.children || []).filter((child: any) => canShowItem(child, IS_ADMIN))
      : [];

  const handleResponsiveTabClick = (item: any) => {
    if (item?.type === 'accordion') {
      const visibleChildren = (item?.children || []).filter((child: any) =>
        canShowItem(child, IS_ADMIN),
      );
      const isSameExpanded = responsiveExpandedItem === item?.value;

      setMobileExpandedItem({
        pathname,
        value: isSameExpanded ? '' : item?.value || '',
      });

      const hasActiveChild = visibleChildren.some((child: any) =>
        pathname?.startsWith(child?.path),
      );
      const hasChildTabMatch = visibleChildren.some((child: any) => matchesChildItem(child));
      const firstEnabledChild = visibleChildren.find((child: any) => child?.enabled !== false);
      if (!isSameExpanded && !hasActiveChild && !hasChildTabMatch && firstEnabledChild?.path) {
        navigate(firstEnabledChild.path);
      }
      return;
    }

    setMobileExpandedItem({ pathname, value: '' });
    if (item?.path) navigate(item.path);
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div className="flex flex-col gap-3 overflow-x-hidden overflow-y-auto px-3 py-3 lg:hidden">
        <div className="-mx-3 overflow-x-auto px-3">
          <div className="flex min-w-max gap-2 pb-1">
            {settingsItems?.map((item: any, index: number) => {
              const isCurrent = matchesTopLevelItem(item);
              const visibleChildren = (item?.children || []).filter((child: any) =>
                canShowItem(child, IS_ADMIN),
              );
              const prefetchPath =
                item?.path || visibleChildren.find((child: any) => child?.enabled !== false)?.path;

              return (
                <button
                  key={`${item?.value || item?.path || item?.title}-${index}`}
                  type="button"
                  onClick={() => handleResponsiveTabClick(item)}
                  {...getRoutePrefetchHandlers(prefetchPath)}
                  className={`flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors ${
                    isCurrent
                      ? 'border-primary bg-ucass-active-bg text-ucass-active'
                      : 'border-gray-200 dark:border-border bg-white dark:bg-card text-gray-700 dark:text-foreground'
                  } ${item?.enabled === false ? 'cursor-not-allowed opacity-60' : ''}`}
                  disabled={item?.enabled === false}
                >
                  <Icon name={item?.icon as IconType} className="h-4.5 w-4.5 p-0.5" />
                  <span className={item?.isSmall ? 'text-xs' : ''}>{item?.title}</span>
                  {item?.type === 'accordion' && (
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform ${
                        mobileExpandedItem === item?.value ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {!!activeResponsiveChildren.length && (
          <div className="min-h-[9rem] overflow-hidden rounded-2xl border border-gray-200 dark:border-border bg-white dark:bg-card shadow-sm">
            <div className="border-b border-gray-200 dark:border-border px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-muted-foreground">
                {activeResponsiveItem?.title}
              </p>
            </div>
            <div className="flex flex-col">
              {activeResponsiveChildren.map(
                ({ title, path, icon, extraActiveTab, enabled }: any, index: number) => {
                  const isChildActive =
                    pathname === path ||
                    extraActiveTab?.some((segment: string) => pathname?.includes(segment));

                  return (
                    <button
                      key={`${path || title}-${index}`}
                      type="button"
                      onClick={() => path && navigate(path)}
                      {...getRoutePrefetchHandlers(path)}
                      disabled={enabled === false}
                      className={`flex min-h-11 w-full items-center gap-3 border-b border-gray-100 dark:border-border px-4 py-3 text-left text-sm font-medium last:border-b-0 ${
                        isChildActive
                          ? 'bg-ucass-active-bg text-ucass-active'
                          : 'bg-white dark:bg-card text-gray-700 dark:text-foreground'
                      } ${enabled === false ? 'cursor-not-allowed opacity-60' : ''}`}
                    >
                      <Icon name={icon as IconType} className="h-4.5 w-4.5 shrink-0 p-0.5" />
                      <span className="truncate">{title}</span>
                    </button>
                  );
                },
              )}
            </div>
          </div>
        )}
      </div>

      <div className="hidden h-full min-h-0 overflow-y-auto overflow-x-hidden lg:flex lg:flex-col">
        <div className="mcm-adminnav-search">
          <Icon name={'SearchLine' as IconType} className="h-4 w-4" />
          <input
            value={navSearch}
            onChange={(event) => setNavSearch(event.target.value)}
            placeholder="Search admin"
            aria-label="Filter admin sections"
          />
        </div>
        {/* Once you are on a screen there was no way back to the Admin landing
            page — the nav lists sections but never the overview itself. */}
        <NavLink
          to="/admin-settings"
          end
          className={({ isActive }) => `mcm-adminnav-all ${isActive ? 'on' : ''}`}
        >
          <Icon name={'Grid' as IconType} className="h-4 w-4" />
          All admin screens
        </NavLink>
        <div className="mcm-adminnav h-full min-h-0 divide-y divide-gray-200 dark:divide-border">
          {!searchedItems?.length ? (
            <p className="mcm-adminnav-empty">No section matches that.</p>
          ) : null}
          {searchedItems?.map(
            ({ type, icon = '', path, title, children, value, enabled, isSmall }, index: number) => {
              const isActive = value === activeItem;
              if (type === 'accordion') {
                const visibleChildren = (children || [])?.filter((child: any) =>
                  canShowItem(child, IS_ADMIN),
                );

                if (visibleChildren?.length === 0) return null;
                return (
                  <Accordion
                    key={index}
                    type="single"
                    value={openAccordionItem}
                    onValueChange={(v) => setManualActiveItem({ pathname, value: v })}
                    collapsible
                  >
                    <AccordionItem value={value} className="">
                      <AccordionTrigger className="p-0 items-center" isActive={isActive}>
                        <div className="flex items-center w-full px-3 h-14 gap-2 cursor-pointer font-medium whitespace-nowrap">
                          {/* Explicit group-hover on the icon and label (the Trigger button
                              in accordion.tsx carries the `group` class) — same mechanism as
                              the active-state color, just for hover. */}
                          <Icon name={icon as IconType} className="w-6 h-6 p-0.5 group-hover:text-primary" />
                          <span className={`group-hover:text-primary ${isSmall ? 'text-xs' : ''}`}>{title}</span>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="border md:border-0  md:bg-ucass-primary-200/20 bg-white dark:bg-card z-10 relative">
                        {visibleChildren?.map(
                          ({ title, path, icon, extraActiveTab, enabled }: any, index: number) => {
                            return (
                              <Tile
                                key={index}
                                {...{ title, path, icon, extraActiveTab, children, enabled, isSmall }}
                              />
                            );
                          },
                        )}
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                );
              } else {
                return <Tile key={index} {...{ title, path, icon, children, enabled, isSmall }} />;
              }
            },
          )}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;

const Tile = ({ title, path, icon, extraActiveTab, children, enabled, isSmall }: any) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isEnabled = enabled !== false;

  const isActive =
    pathname === path || extraActiveTab?.some((segment: string) => pathname?.includes(segment));
  const isChildrenExist = Boolean(children && children?.length);
  return (
    <div
      className={`flex items-center w-full px-3 min-h-14 h-14 gap-2 cursor-pointer ${isActive ? (isChildrenExist ? 'text-primary' : 'text-ucass-active bg-ucass-active-bg border-r-primary border-r-2') : `text-gray-900/80 dark:text-foreground/80 ${isEnabled ? 'hover:text-primary' : ''}`} ${isChildrenExist ? 'pl-10' : ''} ${!isEnabled ? 'text-gray-400 opacity-60' : ''}`}
      {...getRoutePrefetchHandlers(path)}
      onClick={() => {
        if (!isEnabled || !path) return;
        navigate(path);
      }}
    >
      <Icon name={icon as IconType} className="w-5 h-5 p-0.5" />
      <p title={title} className={`font-medium truncate ${isSmall ? 'text-xs' : 'text-sm'}`}>
        {title}
      </p>
      {!isEnabled && <span className="text-xs">🔒</span>}
    </div>
  );
};
