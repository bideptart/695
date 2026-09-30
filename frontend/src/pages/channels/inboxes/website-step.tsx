import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import RichTextField from '@/pages/admin-settings/captain/rich-text-field';
import { useWizard } from './wizard-context';

const fieldClass =
  'min-h-10 rounded-xl border border-gray-300 dark:border-border bg-white dark:bg-card px-3 text-sm text-gray-700 dark:text-foreground shadow-sm outline-none focus:border-primary dark:focus:border-primary focus:ring-4 focus:ring-primary/10';

const DEFAULT_WIDGET_COLOR = '#1f93ff'; // matches Channel::WebWidget's `widget_color` column default

/**
 * /channels/inboxes/new/website — dedicated Website (Channel::WebWidget)
 * step, matching the reference screenshots (Website Name, Website Domain,
 * Widget Color swatch, Welcome Heading, a rich-text Welcome Tagline with a
 * char counter, "Enable channel greeting" Disabled/Enabled dropdown).
 * Registered as its own static route in router/index.tsx, same precedent
 * as telegram-step.tsx, ranked ahead of the generic `new/:channelType` ->
 * CreateInboxStep catch-all.
 *
 * The form fields here map onto two different backend records once
 * add-agents-step.tsx submits: website_url/widget_color/welcome_title/
 * welcome_tagline become Channel::WebWidget columns via
 * buildChannelAttributes('website', ...), while greeting_enabled/
 * greeting_message are Inbox-level columns (not on the channel at all —
 * see Inbox#greeting_enabled in mcm-repos/inbox-api's schema) built by
 * buildInboxAttributes and threaded through separately as
 * `inboxAttributes` on the submission (see add-agents-step.tsx).
 *
 * Reuses the existing admin-settings/captain RichTextField component for
 * Welcome Tagline (Bold/Italic/Link/lists/Undo/Redo toolbar + char
 * counter) — the same widget the Captain module's own (separate,
 * captain-api-backed) Add Inbox wizard already uses for this exact field,
 * so the two flows look and feel identical even though this one submits
 * to inbox-api instead.
 */
const WebsiteStep = () => {
  const navigate = useNavigate();
  const { draft, setDraft, setChannelField } = useWizard();

  useEffect(() => {
    if (draft.channelType !== 'website') {
      setDraft((prev) => ({
        ...prev,
        channelType: 'website',
        name: '',
        channelFields: { widget_color: DEFAULT_WIDGET_COLOR, welcome_title: 'Hi there!' },
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const websiteUrl = draft.channelFields.website_url || '';
  const widgetColor = draft.channelFields.widget_color || DEFAULT_WIDGET_COLOR;
  const welcomeTitle = draft.channelFields.welcome_title ?? '';
  const welcomeTagline = draft.channelFields.welcome_tagline || '';
  const greetingEnabled = draft.channelFields.greeting_enabled === 'true';
  const greetingMessage = draft.channelFields.greeting_message || '';

  const canContinue = draft.name.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
      <div className="flex flex-col gap-4">
        <div>
          <div className="text-base font-bold text-gray-950 dark:text-white">Website channel</div>
          <p className="mt-1 text-xs text-gray-500">
            Create a channel for your website and start supporting your customers via your
            website widget.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Website Name</Label>
          <Input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g. Acme Inc"
            className="bg-gray-50 dark:bg-gray-800"
            autoFocus
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Website Domain</Label>
          <Input
            type="text"
            value={websiteUrl}
            onChange={(e) => setChannelField('website_url', e.target.value)}
            placeholder="e.g. acme.com"
            className="bg-gray-50 dark:bg-gray-800"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Widget Color</Label>
          {/* appearance-none + the ::-webkit-color-swatch(-wrapper) overrides
             strip Chrome/Safari's default inner swatch padding+border, which
             otherwise makes this render as an oversized, near-square blob
             regardless of the outer h-8/w-14 -- with them stripped, the
             outer size below is what actually determines the compact,
             rounded pill shown here. */}
          <input
            type="color"
            value={widgetColor}
            onChange={(e) => setChannelField('widget_color', e.target.value)}
            style={{ width: 56, height: 28 }}
            className="cursor-pointer appearance-none rounded-md border border-gray-300 p-0 dark:border-border [&::-webkit-color-swatch]:rounded-[5px] [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:rounded-[5px] [&::-webkit-color-swatch-wrapper]:p-0"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Welcome Heading</Label>
          <Input
            type="text"
            value={welcomeTitle}
            onChange={(e) => setChannelField('welcome_title', e.target.value)}
            placeholder="e.g. Hi there!"
            className="bg-gray-50 dark:bg-gray-800"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Welcome Tagline</Label>
          <RichTextField
            value={welcomeTagline}
            onChange={(html) => setChannelField('welcome_tagline', html)}
            maxLength={255}
            placeholder="We are here to help you out!!!"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Enable channel greeting</Label>
          <select
            value={greetingEnabled ? 'enabled' : 'disabled'}
            onChange={(e) => setChannelField('greeting_enabled', String(e.target.value === 'enabled'))}
            className={fieldClass}
          >
            <option value="disabled">Disabled</option>
            <option value="enabled">Enabled</option>
          </select>
          <p className="text-xs text-gray-400">
            Auto-send a greeting message when customers start a conversation.
          </p>
          {greetingEnabled && (
            <Input
              type="text"
              value={greetingMessage}
              onChange={(e) => setChannelField('greeting_message', e.target.value)}
              placeholder="e.g. We typically reply within a few minutes."
              className="mt-1 bg-gray-50 dark:bg-gray-800"
            />
          )}
        </div>

        <Button
          type="button"
          variant="channelCreate"
          size="lg"
          className="w-fit"
          disabled={!canContinue}
          onClick={() => navigate('/channels/inboxes/new/agents')}
        >
          Create Website Channel
        </Button>
      </div>
    </div>
  );
};

export default WebsiteStep;
