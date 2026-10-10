import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useInboxes } from '@/hooks/channels/use-inboxes';
import { handleAlert } from '@/lib/utils';
import {
  CHANNEL_TYPE_KEY_TO_STI,
  buildChannelAttributes,
  buildOwnNumberSmsAttributes,
  buildInboxAttributes,
  buildTwilioChannelAttributes,
} from '@/lib/channels/channel-type-mapping';
import { getChannelTypeDefinition } from '@/mock/inbox/channel-types';
import { useWizard } from './wizard-context';

/** Deterministic avatar color from a uuid, since inbox-api's directory rows
 * (UsersDirectoryContext) carry no color of their own. */
const AVATAR_COLORS = ['#6366f1', '#0ea5e9', '#f97316', '#10b981', '#ec4899', '#8b5cf6'];
const colorForUuid = (uuid: string) => {
  let hash = 0;
  for (let i = 0; i < uuid.length; i += 1) hash = (hash * 31 + uuid.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
};

/**
 * /channels/inboxes/new/agents — last step before the real POST /api/inboxes
 * call (see hooks/channels/use-inboxes.ts#submitInbox). Picking agents stays
 * a pre-creation step, same as the old Dialog wizard did, so this route has
 * no :inboxId yet — the id only exists once this step's "Continue" click
 * succeeds, at which point we navigate to /channels/inboxes/:id/done.
 */
const AddAgentsStep = () => {
  const navigate = useNavigate();
  const { submitInbox } = useInboxes();
  const {
    draft,
    setDraft,
    selectedProvider,
    smsProvider,
    twilioFields,
    setCreatedInbox,
    isSubmitting,
    setIsSubmitting,
    submitError,
    setSubmitError,
  } = useWizard();
  const [agentSearch, setAgentSearch] = useState('');

  const directory = useUsersDirectory();
  const agents = (directory.users || []).map((u: any) => ({
    id: u.uuid as string,
    name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email || u.uuid,
    email: u.email || '',
    avatarColor: colorForUuid(String(u.uuid || '')),
  }));

  const filteredAgents = agents.filter((a) => {
    const q = agentSearch.trim().toLowerCase();
    if (!q) return true;
    return a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q);
  });

  const toggleAgent = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      agentIds: prev.agentIds.includes(id)
        ? prev.agentIds.filter((a) => a !== id)
        : [...prev.agentIds, id],
    }));
  };

  const handleBack = () => {
    if (!draft.channelType) {
      navigate('/channels/inboxes/new');
      return;
    }
    if (draft.channelType === 'whatsapp') {
      navigate(`/channels/inboxes/new/whatsapp/${selectedProvider || 'cloud'}`);
      return;
    }
    if (draft.channelType === 'sms') {
      navigate(smsProvider ? `/channels/inboxes/new/sms/${smsProvider}` : '/channels/inboxes/new/sms');
      return;
    }
    if (draft.channelType === 'email') {
      // Google/Microsoft OAuth connects land here with
      // draft.channelFields.provider set to 'google'/'microsoft' (see
      // email-step.tsx's handleOauthContinue) — 'manual' is only right
      // for the IMAP/SMTP path (provider 'other'/unset).
      const emailProvider = draft.channelFields.provider;
      const backTarget =
        emailProvider === 'google' || emailProvider === 'microsoft' ? emailProvider : 'manual';
      navigate(`/channels/inboxes/new/email/${backTarget}`);
      return;
    }
    navigate(`/channels/inboxes/new/${draft.channelType}`);
  };

  const handleFinish = async () => {
    if (!draft.channelType) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const isTwilioWhatsapp = draft.channelType === 'whatsapp' && selectedProvider === 'twilio';
      const isTwilioSms = draft.channelType === 'sms' && smsProvider === 'twilio';
      const isOwnNumberSms = draft.channelType === 'sms' && smsProvider === 'numbers';
      const submission = isTwilioWhatsapp || isTwilioSms
        ? {
            name: draft.name.trim(),
            channelTypeSTI: 'Channel::TwilioSms',
            channelAttributes: buildTwilioChannelAttributes(twilioFields, isTwilioSms ? 'sms' : 'whatsapp'),
            agentIds: draft.agentIds,
          }
        : isOwnNumberSms
        ? {
            name: draft.name.trim(),
            channelTypeSTI: 'Channel::Sms',
            channelAttributes: buildOwnNumberSmsAttributes(draft.channelFields.phone_number || ''),
            agentIds: draft.agentIds,
          }
        : {
            name: draft.name.trim(),
            channelTypeSTI: CHANNEL_TYPE_KEY_TO_STI[draft.channelType] as string,
            channelAttributes: buildChannelAttributes(draft.channelType, draft.channelFields),
            agentIds: draft.agentIds,
            // Website's "Enable channel greeting" dropdown maps to
            // Inbox#greeting_enabled/#greeting_message (inbox-level
            // columns, not a Channel::WebWidget field) — see
            // website-step.tsx's header comment.
            inboxAttributes:
              draft.channelType === 'website'
                ? buildInboxAttributes(
                    draft.channelFields.greeting_enabled === 'true',
                    draft.channelFields.greeting_message || '',
                  )
                : undefined,
          };

      const inbox = await submitInbox(submission);
      setCreatedInbox(inbox);
      const displayName =
        inbox?.name ||
        draft.name.trim() ||
        getChannelTypeDefinition(draft.channelType)?.label ||
        'New';
      handleAlert({ type: 'success', text: `"${displayName}" inbox created.` });
      // RCS inbox-creation flow build (rcs-inbox-settings-and-create-flow-build.md):
      // matching Floatchat-web-app's own RCS wizard, an RCS inbox is
      // created with just a name (CHANNEL_EXTRA_FIELDS.rcs is now empty
      // — see that file) and isn't actually usable yet, so this sends
      // the agent straight to the new inbox settings page to fill in
      // sender_name/base_url/api_key instead
      // of the normal "you're all set" Done step every other channel
      // type still gets.
      if (draft.channelType === 'rcs' && inbox?.id) {
        navigate(`/channels/inboxes/${inbox.id}/settings`);
        return;
      }
      navigate(`/channels/inboxes/${inbox?.id ?? 'new'}/done`);
    } catch (error: any) {
      const message =
        error?.response?.data?.error?.message ||
        error?.response?.data?.message ||
        error?.message ||
        'Something went wrong creating this inbox. Please try again.';
      setSubmitError(message);
      handleAlert({ type: 'error', text: message });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-6">
        <div className="text-base font-bold text-gray-950 dark:text-white">Add Agents</div>
        <p className="text-xs text-gray-500">
          Pick which team members can see and reply to this inbox's conversations. Leave empty to
          allow everyone.
        </p>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <Input
            type="text"
            value={agentSearch}
            onChange={(e) => setAgentSearch(e.target.value)}
            placeholder="Search team members..."
            className="pl-9"
          />
        </div>
        <div className="flex flex-col gap-1 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700">
          {filteredAgents.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-gray-400">
              No team members found.
            </div>
          ) : (
            filteredAgents.map((a) => (
              <label
                key={a.id}
                className="flex cursor-pointer items-center gap-2.5 border-b border-gray-50 px-4 py-2.5 last:border-0 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800"
              >
                <Checkbox
                  checked={draft.agentIds.includes(a.id)}
                  onCheckedChange={() => toggleAgent(a.id)}
                />
                <div
                  className="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                  style={{ backgroundColor: a.avatarColor || '#94a3b8' }}
                >
                  {a.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm text-gray-800 dark:text-gray-200">{a.name}</div>
                  <div className="truncate text-xs text-gray-400">{a.email}</div>
                </div>
              </label>
            ))
          )}
        </div>
        {submitError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
            {submitError}
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-gray-700">
        <Button type="button" variant="outline" onClick={handleBack} disabled={isSubmitting}>
          Back
        </Button>
        <Button type="button" variant="primary" onClick={handleFinish} disabled={isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Continue'}
        </Button>
      </div>
    </div>
  );
};

export default AddAgentsStep;
