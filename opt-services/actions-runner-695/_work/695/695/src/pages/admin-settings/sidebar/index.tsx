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
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import { COMPANY_RULES_PATH } from '@/pages/admin-settings/company/company-sections';
import { tabPath } from '@/pages/admin-settings/licensing/slugs';
import { bestActivePath, isUnder } from '@/lib/sidebar-active';
import { prefetchBilling } from '@/pages/admin-settings/licensing/memory';
import { ABSOLUTE, BILLING_SECTIONS } from '@/pages/admin-settings/billing/billing-sections';
import { ACCOUNT_SCREEN_GUARDS, passesFeatureGate } from '@/lib/feature-gate';

export const canShowItem = (item: any, isAdmin: boolean) => {
  if ('visible' in item && item.visible !== true) return false;

  if (isAdmin) return true;

  return true;
};

/* IS_ACCOUNT_ADMIN: the person holds the account-admin role (the one shown as
   "Location admin"), which may set admin scopes alongside the owner.

   companyFeatures is the COMPANY plan and is a different object from `features`
   for a non-administrator (see hooks/rbac.tsx). A row whose route checks the
   plan must check it here too, or the row hides on a screen the route admits —
   which is what MA-3-a was. It defaults to `features` so an older caller keeps
   today's behaviour rather than crashing; both real callers pass it. */
export const adminSettingArr = (
  features: any,
  IS_ADMIN: boolean,
  IS_ACCOUNT_ADMIN = false,
  companyFeatures: any = features,
  IS_GROUP_ADMIN = false,
) =>
  [
    {
      title: 'Captain',
      type: 'accordion',
      value: 'captain',
      icon: 'UserCircleIcon',
      /* Captain carries the entitlement the AI Tools section used to. It
         replaced that section, and the plan module behind it is still
         `knowledge_base`, which the billing screen bills as Captain. Left
         ungated, every plan got the AI feature for free while still being
         charged for it on paper. These are deliberately the same flags the
         removed section used, so nobody who was entitled before loses it. */
      visible:
        Boolean(features?.plan_features?.ai?.action?.agent?.view) ||
        Boolean(features?.plan_features?.ai?.action?.knowledge_base?.view),
      enabled: Boolean(features?.plan_features?.ai?.IS_SHOW),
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
      // Channels is free on every plan, so it is always visible and enabled.
      key: 'admin-settings.channels',
      id: 'channels',
      title: 'Channels',
      type: 'accordion',
      value: 'channels',
      icon: 'WebChat',
      visible: true,
      enabled: true,
      children: [
        { title: 'All Inboxes', path: '/channels', icon: 'InboxIcon', enabled: true },
        {
          // extraActiveTab keeps this row lit through every wizard step.
          title: 'New Inbox',
          path: '/channels/inboxes/new',
          icon: 'PlusIcon',
          extraActiveTab: ['/channels/inboxes/new'],
          enabled: true,
        },
      ],
    },
    {
      // Teams is inbox-api backed like Inboxes; free on every plan.
      key: 'admin-settings.teams',
      id: 'teams',
      title: 'Teams',
      type: 'accordion',
      value: 'teams',
      icon: 'UsersIcon',
      visible: true,
      enabled: true,
      children: [
        { title: 'All Teams', path: '/teams', icon: 'UsersIcon', enabled: true },
        {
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
        {
          title: 'Voicemail PIN rollout',
          path: '/admin-settings/company/voicemail-pin-rollout',
          icon: 'SecurityCheckLine',
          enabled: IS_ADMIN || IS_ACCOUNT_ADMIN,
          visible: IS_ADMIN || IS_ACCOUNT_ADMIN,
        },
        {
          /* The company's handsets and who each belongs to. Beside locations,
             not under People: a room phone has no person, and the reference
             products keep phones with the office for the same reason. */
          title: 'Desk phones',
          icon: 'PhoneIcon',
          path: '/admin-settings/desk-phones',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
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
        /* These three named icons that were never registered anywhere in
           @/assets/icons - `Icon` renders nothing at all for a name it does
           not recognise, so the tab just showed no icon. Swapped for real,
           already-registered icons with the closest matching shape. */
        {
          title: 'Preferences',
          icon: 'SettingsIcon',
          path: '/admin-settings/account/preferences',
        },
        { title: 'My Phone', icon: 'PhoneIcon', path: '/admin-settings/account/phone' },
        {
          /* Video settings were routed and unreachable: the screen lived only
             at `/settings/video`, and when the navigation moved to
             `/admin-settings/account` nothing pointed at it any more.

             The row now asks the SAME function the route asks, with the same
             guard object, so the plan half is answered from the company plan and
             the permission half from the person's role tree. Reading both from
             `features` hid this row from exactly the non-admins the route lets
             in — MA-3-a. */
          title: 'Video',
          icon: 'VideoIcon',
          path: '/admin-settings/account/video',
          visible: passesFeatureGate(ACCOUNT_SCREEN_GUARDS['/admin-settings/account/video'], {
            features,
            companyFeatures,
            IS_ADMIN,
          }),
        },
        {
          title: 'Notifications',
          icon: 'NotificationLine2',
          path: '/admin-settings/account/notifications',
        },
        {
          title: 'Greetings',
          icon: 'GreetingIcon',
          path: '/admin-settings/account/greetings',
        },
        /* Media Files used to sit here. The library holds the whole company's
           audio — IVR prompts, queue greetings, voicemail — not one person's,
           so it now lives under Phone System beside IVR Menus. The old path
           still redirects there. */
        {
          title: 'Security & Privacy',
          icon: 'SecurityCheckLine',
          path: '/admin-settings/account/security',
        },
      ].filter(Boolean),
    },
    {
      title: 'People',
      type: 'accordion',
      value: 'users',
      icon: 'UsersGroupLine',
      visible:
        IS_ADMIN || Boolean(features?.plan_features?.account_setting?.access?.USER?.action?.view),
      enabled: true,
      children: [
        {
          title: 'People',
          icon: 'ExtensionIcon',
          path: '/admin-settings/people',
        },
        {
          /* What a role can do. */
          title: 'Roles',
          icon: 'RoleIcon',
          path: '/admin-settings/roles',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        {
          /* Who a role reaches: the whole company, chosen locations or chosen
             groups. Saved on the person's record and read by the server on
             every request that acts on a person (report mode until switched
             on). The account owner and account admins set it; the entry is
             shown to both. */
          title: 'Admin scope',
          icon: 'RoleIcon',
          path: '/admin-settings/admin-scope',
          enabled: IS_ADMIN || IS_ACCOUNT_ADMIN,
          visible: IS_ADMIN || IS_ACCOUNT_ADMIN,
        },
        {
          /* How people sign in and how they are provisioned: single sign-on
             status, the inactivity timeout (enforced on the server since 11 Sep
             2026), allowed e-mail domains, and the SCIM provisioning token.
             Owner only: every one of these is a company-wide rule. */
          title: 'Authentication',
          icon: 'RoleIcon',
          path: '/admin-settings/authentication',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        {
          /* The reference table the comment above promises: every capability
             against every kind of person. Explains the model, saves nothing, so
             it sits last. */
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
          title: 'Contact Centres',
          path: '/admin-settings/phone/queues',
          icon: 'CallQueue',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.QUEUE),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          /* Skills only matter to queue routing, so they sit beside queues
             and share the queue permission. */
          title: 'Skills',
          path: '/admin-settings/phone/skills',
          icon: 'Star',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.QUEUE),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          /* A group is a team calls route to, so it belongs beside the other
             routing targets rather than under People. The path keeps the
             platform's own word; only the label changes. */
          title: 'Departments',
          path: '/admin-settings/phone/departments',
          icon: 'DepartmentIcon1',
          enabled: Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          /* The third kind of team: coaches and trainees. Routes nothing, so
             it sits beside Groups and shares their permission. */
          title: 'Coaching Teams',
          path: '/admin-settings/phone/coaching-teams',
          icon: 'UsersIcon',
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
        {
          /* Every number's call flow on one list, each opening the Call Flow
             canvas of Numbers › Update Forwarding. It sits here because the
             flow is made of the things on this menu: queues, groups, menus. */
          title: 'Flow Builder',
          path: '/admin-settings/phone/flow-builder',
          icon: 'CallForwardLine',
          visible: Boolean(features?.plan_features?.phone_system_action?.action?.view),
        },
        {
          /* The company's audio library: the prompts IVR menus play, the
             greetings queues and groups use, and voicemail messages. It was
             under My Account, where it read as one person's files and an admin
             building a menu could not find it. The screen's own permission
             (settings.action.greeting) still decides who may add or delete. */
          title: 'Media Files',
          path: '/admin-settings/phone/media',
          icon: 'MediaIcon',
          extraActiveTab: ['phone/media/'],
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
      /* Listed flat: this nav is two levels deep only, so nesting General
         Settings under "Data & Reporting" would leave it with no way in. */
      children: [
        { title: 'CRM', icon: 'IntegrationIcon', path: '/admin-settings/integration/crm' },
        {
          title: 'General Settings',
          icon: 'SettingsIcon',
          path: '/admin-settings/integration/data-reporting/general-settings',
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
      /* Saved replies agents reuse. Removed with AI Tools on 19 Sep, brought
         back on 30 Sep: it is a messaging feature, not an AI one. */
      key: 'admin-settings.canned_messages',
      id: 'canned_messages',
      title: 'Canned Messages',
      path: '/admin-settings/canned-responses',
      icon: 'ChatLine',
      enabled: IS_ADMIN,
      visible: IS_ADMIN,
    },
    {
      /* The two company-wide defaults applied to people and to departments.
         Both screens already existed and were routed; only the way in from the
         menu was missing. */
      key: 'admin-settings.template',
      id: 'template',
      title: 'Templates',
      icon: 'Templates',
      type: 'accordion',
      value: 'template',
      visible: IS_ADMIN,
      enabled: IS_ADMIN,
      children: [
        {
          title: 'User Settings',
          icon: 'RoleIcon',
          path: '/admin-settings/templates/user-settings',
          enabled: IS_ADMIN,
          visible: IS_ADMIN,
        },
        {
          title: 'Call Handling',
          icon: 'RoleIcon',
          path: '/admin-settings/templates/call-handling',
          enabled:
            IS_ADMIN && Boolean(features?.plan_features?.phone_system_action?.access?.DEPARTMENT),
          visible: IS_ADMIN,
        },
        {
          title: 'WhatsApp',
          icon: 'ShareIcon',
          path: '/admin-settings/templates/whatsapp',
          enabled: Boolean(features?.plan_features?.omni_channel?.IS_SHOW),
          visible: Boolean(features?.plan_features?.omni_channel?.action?.view),
        },
      ].filter(Boolean),
    },
    {
      key: 'admin-settings.broadcasting',
      id: 'broadcasting',
      title: 'Broadcasting',
      icon: 'SoundWave',
      type: 'accordion',
      value: 'broadcasting',
      visible: true,
      enabled: true,
      children: [
        {
          id: 'broadcasting_rcs',
          title: 'RCS',
          path: '/admin-settings/broadcasting/send-sms',
          icon: 'MessageLine',
          extraActiveTab: [
            '/admin-settings/broadcasting/rcs-brands',
            '/admin-settings/broadcasting/templates',
            '/admin-settings/broadcasting/delivery',
            '/admin-settings/broadcasting/schedule',
          ],
          enabled: true,
        },
        { id: 'broadcasting_cascade', title: 'Cascade', path: '/admin-settings/broadcast/cascade', icon: 'SoundWave', enabled: true },
        // These need the templates screens, which are not ported yet. Shown
        // disabled rather than linking somewhere that does not exist.
        { id: 'broadcasting_sms', title: 'SMS', icon: 'SMSLogIcon', path: '', enabled: false },
        { id: 'broadcasting_whatsapp', title: 'WhatsApp', icon: 'WhatsappIcon', path: '', enabled: false },
        { id: 'broadcasting_email', title: 'Email', icon: 'MessageLine', path: '', enabled: false },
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
      /* Licensing: one subscription, a plan per seat (the prototype's left menu,
         in its order). Offered to administrators; each tab is a screen of
         /admin-settings/licensing, which says so plainly when the server side
         is not installed yet. */
      title: 'Billing',
      type: 'accordion',
      value: 'licensing',
      icon: 'Billing',
      /* Everyone signed in sees their own part of it; the server decides the
         person's role and what each tab may show or do (prices are hidden for
         every role but the Account Owner). */
      enabled: true,
      visible: true,
      children: [
        ['My Plans', 'my-plans'],
        ['Subscription', 'subscription'],
        ['Locations', 'locations'],
        ['License Assignment', 'license-assignment'],
        ['Add-ons', 'add-ons'],
        ['Usage & Limits', 'usage'],
        ['Billing & Orders', 'billing-orders'],
        ['Cost Centres', 'cost-centres'],
      ]
        .filter(([, tab]) =>
          /* An Agent's Subscription page said what My Plans already says, so an Agent has two tabs; a Group Admin keeps three. */
          IS_ADMIN || IS_ACCOUNT_ADMIN ? true : (IS_GROUP_ADMIN ? ['my-plans', 'subscription', 'add-ons'] : ['my-plans', 'add-ons']).includes(tab),
        )
        .map(([title, tab]) => ({ title, path: tabPath(tab), icon: 'BillingPlanIcon' }))
        /* The two records that still live on the existing billing pages, where the
           money is really taken and the invoices really are: adding credits (Stripe)
           and the invoice list. Everything else the old Billing menu offered is now
           inside the seven tabs above. The old pages stay reachable by address. */
        .concat(
          (IS_ADMIN ? BILLING_SECTIONS : []).filter((section) => section.path === 'purchase' || section.path === 'invoices').map((section) => ({
            title: section.path === 'purchase' ? 'Add credits' : 'Invoices',
            path: ABSOLUTE(section),
            icon: section.icon,
          })),
        ),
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
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user = {} } = useUser();
  /* Get the Billing data and screens ready while the person is elsewhere in Admin,
     so that opening Billing shows a finished page. */
  const prefetchUid = String((user as { user_info?: { uuid?: string } })?.user_info?.uuid ?? '');
  useEffect(() => {
    if (!prefetchUid) return;
    const w = window as unknown as { requestIdleCallback?: (f: () => void) => number };
    const run = () => void prefetchBilling(prefetchUid);
    if (w.requestIdleCallback) w.requestIdleCallback(run);
    else window.setTimeout(run, 1200);
  }, [prefetchUid]);
  const { features, companyFeatures } = useCompanyFeatures();
  const IS_ADMIN = user?.user_info?.role === 'ADMIN';
  const IS_ACCOUNT_ADMIN = String(user?.user_info?.role || '').toUpperCase() === 'MANAGER';
  const IS_GROUP_ADMIN = String(user?.user_info?.role || '').toUpperCase() === 'SUB-ADMIN';
  const settingsItems = useMemo(
    () => adminSettingArr(features, IS_ADMIN, IS_ACCOUNT_ADMIN, companyFeatures, IS_GROUP_ADMIN),
    [features, IS_ADMIN, IS_ACCOUNT_ADMIN, companyFeatures, IS_GROUP_ADMIN],
  );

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
    (child?.path ? isUnder(pathname, child.path) : false) ||
    child?.extraActiveTab?.some((segment: string) => pathname?.includes(segment));
  const matchesTopLevelItem = (item: any) =>
    (item?.path ? isUnder(pathname, item.path) : false) ||
    item?.children?.some((child: any) => matchesChildItem(child));

  const activeItem = useMemo(() => {
    if (!pathname) return '';
    const matchedParent = settingsItems?.find((item: any) => matchesTopLevelItem(item));
    return matchedParent?.value || '';
  }, [pathname, settingsItems]);

  /* Every entry the sidebar can show, flat, to pick the one to highlight. */
  const activePath = useMemo(
    () =>
      bestActivePath(
        pathname ?? '',
        (settingsItems ?? []).flatMap((item: any) => [item, ...((item?.children as any[]) ?? [])]),
      ),
    [pathname, settingsItems],
  );

  const hasManualActiveItem = manualActiveItem?.pathname === pathname;
  const openAccordionItem = hasManualActiveItem ? manualActiveItem.value : activeItem;
  const mobileGroups = settingsItems.map((item: any) => ({
    ...item,
    entries: (item.type === 'accordion' ? item.children || [] : [item])
      .filter((child: any) => child.path && canShowItem(child, IS_ADMIN)),
  }));
  const mobileSelection = mobileGroups.flatMap((item: any) => item.entries)
    .filter((item: any) => matchesChildItem(item))
    .sort((a: any, b: any) => b.path.length - a.path.length)[0]?.path || '';

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <label className="flex min-w-0 flex-col gap-1.5 px-3 py-3 lg:hidden">
        <span className="text-xs font-medium text-gray-500">Settings section</span>
        <select
          className="min-h-11 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 text-base text-gray-900"
          value={pathname === '/admin-settings' ? '/admin-settings' : mobileSelection}
          onChange={event => navigate(event.target.value)}
        >
          <option value="" disabled>Choose a settings page</option>
          <option value="/admin-settings">All settings screens</option>
          {mobileGroups.map((item: any) => (
            <optgroup key={item.value || item.title} label={item.title} disabled={item.enabled === false}>
              {item.entries.map((child: any) => (
                <option key={child.path} value={child.path} disabled={child.enabled === false}>
                  {child.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="hidden h-full min-h-0 overflow-y-auto overflow-x-hidden lg:flex lg:flex-col">
        <div className="mcm-adminnav-search">
          {/* 15px, not 16: the same size the hub's search field and the
              header's use. At 16 this mark read as the heavy one of the three. */}
          <Icon name={'SearchLine' as IconType} className="h-[15px] w-[15px]" />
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
          All settings screens
        </NavLink>
        <div className="mcm-adminnav h-full min-h-0 divide-y divide-gray-200">
          {!searchedItems?.length ? (
            <p className="mcm-adminnav-empty">No section matches that.</p>
          ) : null}
          {searchedItems?.map(
            ({ type, icon = '', path, title, children, value, enabled }, index: number) => {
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
                          <Icon name={icon as IconType} className="w-6 h-6 p-0.5" />
                          {title}
                        </div>
                      </AccordionTrigger>
                      <AccordionContent className="border md:border-0  md:bg-ucass-primary-200/20 bg-white z-10 relative">
                        {visibleChildren?.map(
                          ({ title, path, icon, extraActiveTab, enabled }: any, index: number) => {
                            return (
                              <Tile
                                key={index}
                                {...{ title, path, icon, extraActiveTab, children, enabled, activePath }}
                              />
                            );
                          },
                        )}
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                );
              } else {
                return <Tile key={index} {...{ title, path, icon, children, enabled, activePath }} />;
              }
            },
          )}
        </div>
      </div>
    </div>
  );
};

export default Sidebar;

const Tile = ({ title, path, icon, extraActiveTab, children, enabled, activePath }: any) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isEnabled = enabled !== false;

  const isActive =
    activePath !== undefined
      ? Boolean(path) && path === activePath
      : pathname === path || extraActiveTab?.some((segment: string) => pathname?.includes(segment));
  const isChildrenExist = Boolean(children && children?.length);
  return (
    <div
      className={`flex items-center w-full px-3 min-h-14 h-14 gap-2 cursor-pointer ${isActive ? (isChildrenExist ? 'text-primary' : 'text-primary bg-ucass-primary-200/50 border-r-primary border-r-2') : 'text-gray-900/80'} ${isChildrenExist ? 'pl-10' : ''} ${!isEnabled ? 'text-gray-400 opacity-60' : ''}`}
      {...getRoutePrefetchHandlers(path)}
      onClick={() => {
        if (!isEnabled || !path) return;
        navigate(path);
      }}
    >
      <Icon name={icon as IconType} className="w-5 h-5 p-0.5" />
      <p title={title} className="font-medium truncate text-sm">
        {title}
      </p>
      {!isEnabled && <span className="text-xs">🔒</span>}
    </div>
  );
};
