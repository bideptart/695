import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { WizardProvider, useWizard } from './wizard-context';

/**
 * The full-page, deep-linkable replacement for the old Dialog-based
 * add-inbox-wizard.tsx (see git history) — matches the reference "Floatchat"
 * screenshots' step-rail layout, but as a routed page instead of a modal, so
 * a URL like /channels/inboxes/new/whatsapp is bookmarkable/shareable and
 * refresh-safe (per the "manage all routes" requirement — every step below
 * corresponds to exactly one router/index.tsx route under the `channels`
 * route's `inboxes` children).
 *
 * Mounted once by that parent route's `element`, so it (and the
 * WizardProvider it wraps) stays mounted while only the <Outlet/> content
 * changes as the user moves between steps — that's what lets the draft
 * survive client-side navigation between steps without lifting state up
 * into the router itself.
 */
type StepKey = 'channel' | 'provider' | 'create' | 'agents' | 'done';

const BASE_STEPS: { key: StepKey; title: string; desc: string }[] = [
  { key: 'channel', title: 'Choose Channel', desc: 'Choose the channel you want to create.' },
  { key: 'create', title: 'Create Inbox', desc: 'Name the inbox and connect your account.' },
  { key: 'agents', title: 'Add Agents', desc: 'Add team members to the inbox.' },
  { key: 'done', title: 'Voilà!', desc: 'You are all set to go!' },
];

const WHATSAPP_PROVIDER_STEP = {
  key: 'provider' as const,
  title: 'Select Provider',
  desc: 'Choose your WhatsApp API provider.',
};

const SMS_PROVIDER_STEP = {
  key: 'provider' as const,
  title: 'Select Provider',
  desc: 'Your numbers or Twilio.',
};

/** Channels whose wizard has a provider sub-step (their own picker page). */
const PROVIDER_CHANNELS = ['whatsapp', 'sms'] as const;

/** Reads the current step from the URL rather than tracking it as local
 * state, so the rail always reflects reality even on a hard refresh or a
 * pasted deep link — the whole point of this being routed now. */
const useCurrentStepKey = (): StepKey => {
  const { pathname } = useLocation();
  const idx = pathname.indexOf('/inboxes/');
  const rest = idx === -1 ? '' : pathname.slice(idx + '/inboxes/'.length).replace(/\/+$/, '');

  if (rest === '' || rest === 'new') return 'channel';
  if (rest === 'new/whatsapp' || rest === 'new/sms') return 'provider';
  if (rest === 'new/agents') return 'agents';
  if (/\/done$/.test(rest)) return 'done';
  return 'create'; // new/:channelType, new/whatsapp/:provider, new/sms/:provider
};

const WizardShellInner = () => {
  const navigate = useNavigate();
  const { draft, selectedProvider, smsProvider } = useWizard();
  const currentStep = useCurrentStepKey();
  const { pathname } = useLocation();
  // On the picker page itself the draft's channelType isn't set yet (the
  // provider sub-step sets it), so read the flow from the URL there.
  const providerFlow: 'whatsapp' | 'sms' | null = /\/inboxes\/new\/sms(\/|$)/.test(pathname)
    ? 'sms'
    : /\/inboxes\/new\/whatsapp(\/|$)/.test(pathname)
      ? 'whatsapp'
      : (PROVIDER_CHANNELS as readonly string[]).includes(draft.channelType || '')
        ? (draft.channelType as 'whatsapp' | 'sms')
        : null;

  /** Where "‹ Back to Inboxes" goes — one step back within the wizard
   * while mid-flow, and only out to the all-inboxes list from the very
   * first step. Keyed on currentStep (and draft.channelType/
   * selectedProvider for the 'create'/'agents' cases, since those steps'
   * own back destination depends on which channel/provider was picked). */
  const backDestination = (): string => {
    switch (currentStep) {
      case 'channel':
        return '/channels';
      case 'provider':
        return '/channels/inboxes/new';
      case 'create':
        return providerFlow ? `/channels/inboxes/new/${providerFlow}` : '/channels/inboxes/new';
      case 'agents':
        if (draft.channelType === 'whatsapp') {
          return `/channels/inboxes/new/whatsapp/${selectedProvider || 'cloud'}`;
        }
        if (draft.channelType === 'sms') {
          return smsProvider ? `/channels/inboxes/new/sms/${smsProvider}` : '/channels/inboxes/new/sms';
        }
        return `/channels/inboxes/new/${draft.channelType}`;
      case 'done':
      default:
        return '/channels';
    }
  };

  const steps =
    providerFlow && (currentStep === 'provider' || currentStep === 'create')
      ? [BASE_STEPS[0], providerFlow === 'sms' ? SMS_PROVIDER_STEP : WHATSAPP_PROVIDER_STEP, ...BASE_STEPS.slice(1)]
      : BASE_STEPS;

  const stepIndex = steps.findIndex((s) => s.key === currentStep);

  return (
    <div className="grid h-full min-h-0 w-full grid-cols-[260px_1fr] overflow-hidden bg-white dark:bg-gray-900">
      <div className="flex flex-col gap-1 overflow-y-auto border-r border-gray-100 bg-gray-50/60 p-5 dark:border-gray-700 dark:bg-gray-900/40">
        <button
          type="button"
          onClick={() => navigate(backDestination())}
          className="mb-3 w-fit text-xs text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
        >
          ‹ Back to Inboxes
        </button>
        <div className="mb-4 text-sm font-bold text-gray-950 dark:text-white">Add Inbox</div>
        <div className="flex flex-col gap-5">
          {steps.map((s, i) => (
            <div key={s.key} className="flex items-start gap-3">
              <div
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  stepIndex > i
                    ? 'bg-primary text-white'
                    : stepIndex === i
                      ? 'border-2 border-primary bg-white text-primary'
                      : 'border border-gray-300 text-gray-400'
                }`}
              >
                {stepIndex > i ? <Check className="size-3.5" /> : i + 1}
              </div>
              <div>
                <div
                  className={`text-xs font-bold ${stepIndex === i ? 'text-primary' : 'text-gray-700'}`}
                >
                  {s.title}
                </div>
                <div className="text-[11px] text-gray-400">{s.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <Outlet />
      </div>
    </div>
  );
};

const WizardShell = () => (
  <WizardProvider>
    <WizardShellInner />
  </WizardProvider>
);

export default WizardShell;
