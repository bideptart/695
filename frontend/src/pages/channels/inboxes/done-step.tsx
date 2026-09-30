import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWizard } from './wizard-context';

/**
 * /channels/inboxes/:inboxId/done — real inbox id in the URL now that
 * creation succeeded, so this screen is itself a valid deep link (e.g. from
 * a "view confirmation" notification) even though in normal use it's only
 * ever reached right after add-agents-step.tsx's submit. Falls back to the
 * WizardProvider's in-memory `createdInbox` for the name, since inbox-api
 * has no GET /api/inboxes/:id today to refetch a single inbox by id.
 *
 * For a Website (Channel::WebWidget) inbox, also renders the real, copyable
 * embed `<script>` snippet using the `website_token` the backend exposes
 * via Inbox#channel_summary (see channel-type-mapping.ts's
 * mapInboxApiInboxToInbox -> channelData.websiteToken) — matching the
 * reference "Voilà! Your Inbox is ready!" screenshot's format, and loading
 * this app's own `/packs/js/sdk.js` (confirmed present under frontend's
 * public/ folder) rather than a placeholder path. Every other channel type
 * keeps the original generic "Voilà! You're all set" message.
 *
 * Website-widget-consolidation (final): sdk.js's run() always talks to
 * inbox-api now (see src/sdk/index.js's header comment) -- there's no more
 * captain-api widget backend to fall back to, so the snippet below doesn't
 * need a `backend: 'inbox-api'` flag. `inboxApiUrl` doesn't need to be
 * spelled out here either -- sdk.js has its own build-time default
 * (VITE_INBOX_API_BASE_URL baked into DEFAULT_INBOX_API_URL, see
 * src/sdk/index.js's own comment) that a run() call falls back to when it's
 * omitted, so this deployment's backend URL isn't sitting in plain text on
 * every customer's site.
 */
const DoneStep = () => {
  const navigate = useNavigate();
  const { inboxId } = useParams<{ inboxId: string }>();
  const { createdInbox, resetDraft } = useWizard();
  const [copied, setCopied] = useState(false);

  const name =
    createdInbox?.name || (inboxId && inboxId !== 'new' ? `Inbox #${inboxId}` : 'Your inbox');

  const websiteToken = createdInbox?.channelType === 'website' ? createdInbox?.channelData?.websiteToken : undefined;
  const embedOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const embedSnippet = websiteToken
    ? `<script>
  (function(d,t) {
    var BASE_URL="${embedOrigin}";
    var g=d.createElement(t),s=d.getElementsByTagName(t)[0];
    g.src=BASE_URL+"/packs/js/sdk.js";
    g.async = true;
    s.parentNode.insertBefore(g,s);
    g.onload=function(){
      window.floatchatSDK.run({
        websiteToken: '${websiteToken}',
        baseUrl: BASE_URL
      })
    }
  })(document,"script");
</script>`
    : '';

  const copySnippet = () => {
    if (!embedSnippet) return;
    navigator.clipboard.writeText(embedSnippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-6">
        {websiteToken ? (
          <>
            <div className="text-base font-bold text-gray-950 dark:text-white">
              Voilà! Your Inbox is ready!
            </div>
            <p className="text-sm text-gray-500">
              Paste this before the closing &lt;/body&gt; tag of any page you want this widget on.
            </p>
            <div className="flex items-start gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800">
              <code className="flex-1 overflow-x-auto whitespace-pre text-xs text-gray-700 dark:text-gray-200">
                {embedSnippet}
              </code>
              <button
                type="button"
                onClick={copySnippet}
                className="shrink-0 text-gray-500 hover:text-primary dark:text-gray-400 dark:hover:text-primary"
                title="Copy"
              >
                {copied ? <Check className="size-4 text-green-600" /> : <Copy className="size-4" />}
              </button>
            </div>
            <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-700 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300">
              This website inbox is live. {name} has been added to your Channels → Inboxes list.
            </div>
          </>
        ) : (
          <>
            <div className="text-base font-bold text-gray-950 dark:text-white">
              Voilà! You're all set
            </div>
            <p className="text-sm text-gray-500">
              {name} has been added to your Channels → Inboxes list.
            </p>
          </>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-gray-700">
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            resetDraft();
            navigate('/channels');
          }}
        >
          All Setup Done
        </Button>
      </div>
    </div>
  );
};

export default DoneStep;
