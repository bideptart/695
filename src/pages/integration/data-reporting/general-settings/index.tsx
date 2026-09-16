import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Icon } from '@/assets/icons/icon';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const GeneralSettings = () => {
  const { user } = useUser();

  return (
    <div className="w-full min-w-0 bg-gray-200/15 flex flex-col overflow-hidden">
      <div className="mcm-intpage-head">
        <div className="mcm-intpage-eyebrow">Integration</div>
        {/* Subtitle behind the mark, as on the CRM page next to it. */}
        <div className="flex items-center gap-1.5">
          <h1>General Settings</h1>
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
              How call and message data is shared with the systems you have connected.
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div className="w-full p-3 overflow-y-auto xs:max-h-[62vh] md:max-h-full">
        <div className="space-y-5 rounded-xl border border-gray-200 bg-white p-4">
          <div>
            <div className="text-md font-semibold text-gray-900">App Credentials</div>
            <div className="mt-0.5 text-xs text-gray-500">
              Use these to access the Zapier platform. Keep them private and secure.
            </div>
          </div>

          <CredentialItem
            label="API Key"
            description="Use the API key to connect your app with Zapier."
            value={user?.uuid}
          />
          <CredentialItem
            label="Client Secret"
            description="Use the client secret to get an access token when using OAuth."
            value="d6d5ed116231378022040f108c9607cd"
          />
        </div>
      </div>
    </div>
  );
};

const CredentialItem = ({
  label,
  description,
  value,
}: {
  label: string;
  description: string;
  value: string;
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator?.clipboard?.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    handleAlert({ text: 'Copied successfully!', type: 'success' });
  };

  return (
    <div>
      <label className="block text-sm font-medium text-gray-900">{label}</label>
      <p className="mt-0.5 text-xs text-gray-500">{description}</p>
      {/* Square-cornered and unfilled, this box was the only sharp edge on a
          page of rounded cards, and read as a table cell rather than a field.
          Rounded, lightly filled, and less vertical padding. */}
      <div className="mt-2 flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1 sm:flex-row sm:items-center">
        <Input
          readOnly
          type={isVisible ? 'text' : 'password'}
          value={value}
          className="min-w-0 max-w-xl border-none bg-transparent p-0 font-mono text-sm"
        />
        <div className="flex shrink-0 gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="hover:text-black cursor-pointer"
            onClick={handleCopy}
          >
            <Icon name={copied ? 'VerifiedCheck' : 'CopyLine'} className="w-4 h-4" />
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="hover:text-black cursor-pointer"
            onClick={() => setIsVisible(!isVisible)}
          >
            <Icon name={isVisible ? 'EyeLineOff' : 'EyeLine'} className="w-4 h-4" />
            {isVisible ? 'Hide' : 'Show'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default GeneralSettings;
