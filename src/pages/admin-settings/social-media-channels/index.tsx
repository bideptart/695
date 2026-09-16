/* eslint-disable no-constant-condition */
import { InfoIcon } from '@/assets/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCompanyFeatures } from '@/hooks/rbac';
import TelegramChannel from './telegram-channel';
import WhatsappChannel from './whatsapp-channel';
import InstagramChannel from './instagram-channel';
import FacebookChannel from './facebook-channel';
const SocialMediaChannels = () => {
  const { features } = useCompanyFeatures();
  const ominiChannelAccess = features?.plan_features?.omni_channel?.access || {};
  return (
    <section className="w-full flex flex-col bg-gray-200/15">
      <div className="flex min-h-[65px] items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 flex-none items-center justify-center rounded-xl bg-blue-50 text-blue-600"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5">
              <path
                d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div className="flex items-center gap-1.5">
            <h1 className="text-lg font-semibold leading-tight text-gray-900">Social Media Channels</h1>
            {/* Subtitle behind the mark, as on every other settings page. */}
            <Tooltip>
              <TooltipTrigger
                type="button"
                aria-label="About this page"
                className="flex cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                </svg>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="mcm-infotip">
                The WhatsApp, Instagram, Facebook and Telegram accounts connected to this workspace.
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
        {/* <div className="flex gap-2">
          <Button type="button" variant={'outline'}>
            <Plus className="w-3 h-3" />
            Add Channel
          </Button>
          <Button type="button" className="bg-white" variant={'secondary'}>
            <Refresh className="w-4 h-4" />
            Refresh
          </Button>
        </div> */}
      </div>
      <div className="w-full p-3 flex flex-col gap-3 overflow-y-auto">
        <div className="flex sm:items-center gap-2 bg-white rounded-lg p-3 shadow-[1px_1px_2px_rgba(0,0,0,0.05)]">
          <div className="w-9 h-9 flex items-center justify-center p-2 rounded-full bg-indigo-50 text-indigo-500">
            <InfoIcon />
          </div>
          <p className="text-gray-700 font-medium text-sm">
            Connect your business accounts to engage with customers across multiple platforms.
            Manage all your conversations in one place. Chat with social media users in UCAAS Chat!
            Make sure no fans or customers are lost.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ominiChannelAccess?.FACEBOOK ? <FacebookChannel /> : null}
          {ominiChannelAccess?.INSTAGRAM ? <InstagramChannel /> : null}
          {ominiChannelAccess?.WHATSAPP ? <WhatsappChannel /> : null}
          {/* {ominiChannelAccess?.TELEGRAM ? ( */}
          {true ? <TelegramChannel /> : null}
        </div>
      </div>
    </section>
  );
};

export default SocialMediaChannels;
