import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation } from '@tanstack/react-query';
import { upsertContact } from '@/services/api';
import PhoneInput from 'react-phone-input-2';
import 'react-phone-input-2/lib/style.css';
import {
  Building2,
  Check,
  ChevronDown,
  ExternalLink,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Star,
  StickyNote,
  Tag,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import CustomAvatar from '@/components/custom/custom-avatar';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import CreateLabelDialog from '../chat-nav/create-label-dialog';
import { Input } from '@/components/ui/input';
import { CONTACT_PANEL_MAX_WIDTH, CONTACT_PANEL_MIN_WIDTH } from '@/hooks/messenger/use-contact-panel-width';
import { useUser } from '@/hooks/use-user';
import { cn } from '@/lib/utils';
import { useSocketEvents } from '@/hooks/use-socket-events';
import type {
  Conversation,
  ConversationAssignee,
  ConversationPriority,
} from '@/interfaces/conversation-interface';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { getInboxApiInbox } from '@/services/api/inbox-api';
import type { ChatNavLabelItem, ChatNavTeamItem } from '@/interfaces/chat-nav-interface';
import { PRIORITY_OPTIONS } from '../conversation-list/constants';
import { labelDisplay, teamLabel } from './constants';
import { PriorityIcon } from '../conversation-list/priority-icon';
import Loader from '@/components/custom/loader';

interface ContactPanelProps {
  conversation: Conversation;
  /** Real teams/labels lists, from useChatNav() — the Agent/Team selects
   * and the Conversation Labels section all resolve ids to display names/
   * options against these instead of a mock or hardcoded map, see
   * ./constants.ts's own header comment. */
  teams: ChatNavTeamItem[];
  chatLabels: ChatNavLabelItem[];
  /** Lets "Add Note" hand off to the composer's own Private Note tab
   * instead of duplicating note-writing UI in this panel. */
  onAddNoteClick: () => void;
  onAssigneeChange: (assignee: ConversationAssignee | null) => void;
  onTeamChange: (team: string | null) => void;
  onPriorityChange: (priority: ConversationPriority) => void;
  onAddLabel: (labelId: string) => void;
  onRemoveLabel: (labelId: string) => void;
  onCustomAttributesChange: (attributes: Record<string, string>) => void;
  /** Conversation Participants ("watchers") — Api::Conversations::
   * ParticipantsController. `participantUuids` is the live, already-fetched
   * list for the open conversation (see ../index.tsx, which owns the
   * useConversationList instance this all comes from); `onParticipantsChange`
   * replaces the full list in one call, matching that endpoint's own
   * full-replace contract. */
  participantUuids: string[];
  onParticipantsChange: (userUuids: string[]) => void;
  isParticipantsLoading?: boolean;
  /** Hides the panel; the floating ContactPanelToggle pill brings it back
   * — see ./contact-panel-toggle.tsx and ../conversation-workspace/index.tsx,
   * which owns the open/closed state. */
  onClose: () => void;
  /** Resize state, lifted to the parent (ConversationWorkspaceInner) via
   * useContactPanelWidth so the same live width also positions the
   * floating open/close toggle at this panel's left edge -- see
   * ../conversation-workspace/index.tsx and ./contact-panel-toggle.tsx.
   * Passed straight through from that hook's return value. */
  width: number;
  isDragging: boolean;
  isDesktop: boolean;
  handlePointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  handlePointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  endDrag: (event: React.PointerEvent<HTMLDivElement>) => void;
  adjustWidth: (delta: number) => void;
}

const SectionHeading = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-2 text-xs font-semibold tracking-wide text-black-800 uppercase dark:text-black-500">
    {children}
  </h3>
);

/** Small labeled select row shared by the Agent, Team, and Priority
 * controls below — a bordered pill showing the current value, same visual
 * language as the message thread's own Resolve control
 * (../message-thread.tsx StatusControl) so every dropdown-driven value in
 * the workspace looks consistent. */
const SelectField = ({
  label,
  trigger,
  children,
}: {
  label?: string;
  trigger: React.ReactNode;
  children: React.ReactNode;
}) => (
  <div className="space-y-1">
    {label && <span className="text-xs text-gray-500 dark:text-gray-400">{label}</span>}
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800">
        {trigger}
        <ChevronDown className="size-3.5 shrink-0 text-gray-400" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width)">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
);

/** Conversation Attributes row — one custom key/value pair, with an inline
 * value editor (commits on blur/Enter) and a delete button. Mirrors the
 * reference's per-attribute row (CustomAttribute.vue) minus the typed-
 * attribute-definition machinery (list/date/checkbox types, a definitions
 * schema) our backend has no equivalent of — every value here is a plain
 * string against inbox-api's free-form `custom_attributes` jsonb hash. */
const AttributeRow = ({
  attrKey,
  value,
  onChange,
  onDelete,
}: {
  attrKey: string;
  value: string;
  onChange: (value: string) => void;
  onDelete: () => void;
}) => {
  const [draft, setDraft] = useState(value);
  const commit = () => {
    if (draft !== value) onChange(draft);
  };
  return (
    <div className="flex items-center gap-2 rounded-lg border border-gray-200 px-2.5 py-1.5 dark:border-gray-700">
      <span className="w-1/3 shrink-0 truncate text-xs font-medium text-gray-500 dark:text-gray-400">
        {attrKey}
      </span>
      <Input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            (event.target as HTMLInputElement).blur();
          }
        }}
        className="h-7 flex-1 border-none bg-transparent px-1 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <button
        type="button"
        onClick={onDelete}
        title={`Remove ${attrKey}`}
        className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
};

/** Small "+ Add" form for a new Conversation Attribute key/value pair —
 * expands into two inputs in place of the trigger button itself. */
const AddAttributeRow = ({ onAdd }: { onAdd: (key: string, value: string) => void }) => {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:border-gray-400 hover:text-gray-700 dark:border-gray-600 dark:text-gray-400 dark:hover:text-gray-200"
      >
        <Plus className="size-3.5" />
        Add attribute
      </button>
    );
  }

  const reset = () => {
    setOpen(false);
    setKey('');
    setValue('');
  };

  const submit = () => {
    const trimmedKey = key.trim();
    if (!trimmedKey) return;
    onAdd(trimmedKey, value);
    reset();
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-gray-200 p-2 dark:border-gray-700">
      <Input
        autoFocus
        placeholder="Attribute name"
        value={key}
        onChange={(event) => setKey(event.target.value)}
        className="h-7 text-sm"
      />
      <Input
        placeholder="Value"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') submit();
          if (event.key === 'Escape') reset();
        }}
        className="h-7 text-sm"
      />
      <div className="flex justify-end gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={reset}
          className="rounded-md px-2 py-1 text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!key.trim()}
          className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50"
        >
          Add
        </button>
      </div>
    </div>
  );
};


/** Inline-editable row for a single contact field (Email).
 * Shows a pencil icon on hover; clicking it opens a plain input in-place.
 * Blur or Enter commits; Escape cancels. A spinner runs while the API call
 * is in-flight; a brief red hint appears on failure. */
const EditableContactRow = ({
  icon,
  value,
  inputType = 'text',
  placeholder,
  onSave,
  isSaving,
}: {
  icon: React.ReactNode;
  value?: string;
  inputType?: string;
  placeholder: string;
  onSave: (newValue: string) => void;
  isSaving?: boolean;
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saveError, setSaveError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const open = () => {
    setDraft(value ?? '');
    setSaveError(false);
    setEditing(true);
    // Focus after state flush
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const commit = () => {
    const trimmed = draft.trim();
    setEditing(false);
    if (trimmed !== (value ?? '')) {
      onSave(trimmed);
    }
  };

  const cancel = () => setEditing(false);

  if (editing) {
    return (
      <li className="flex items-center gap-2.5">
        {icon}
        <input
          ref={inputRef}
          type={inputType}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.currentTarget.blur(); }
            if (e.key === 'Escape') { cancel(); }
          }}
          className="h-6 min-w-0 flex-1 rounded border border-primary/40 bg-transparent px-1.5 text-sm text-gray-800 focus:border-primary focus:outline-none dark:text-gray-100"
        />
      </li>
    );
  }

  return (
    <li className="group flex items-center gap-2.5">
      {icon}
      <span className="min-w-0 truncate">
        {isSaving ? (
          <Loader2 className="size-3.5 animate-spin text-gray-400" />
        ) : saveError ? (
          <span className="text-xs text-red-500">Failed to save</span>
        ) : value ? (
          value
        ) : (
          <span className="italic text-gray-400 dark:text-gray-600">{placeholder}</span>
        )}
      </span>
      <button
        type="button"
        onClick={open}
        title="Edit"
        className="shrink-0 rounded p-0.5 text-gray-300 opacity-0 transition-opacity hover:text-primary group-hover:opacity-100 dark:text-gray-600"
      >
        <Pencil className="size-3.5" />
      </button>
    </li>
  );
};

/** Phone-specific editable row — uses react-phone-input-2 in edit mode so
 * the user can pick their country code from the flag dropdown instead of
 * typing a raw dial prefix. Confirm with the tick button or Escape to cancel. */
const EditablePhoneRow = ({
  icon,
  value,
  placeholder,
  onSave,
  isSaving,
}: {
  icon: React.ReactNode;
  value?: string;
  placeholder: string;
  onSave: (newValue: string) => void;
  isSaving?: boolean;
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const open = () => {
    // react-phone-input-2 stores the full number without the leading '+'
    setDraft((value ?? '').replace(/^\+/, ''));
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const full = draft ? `+${draft}` : '';
    if (full !== (value ?? '')) onSave(full);
  };

  const cancel = () => setEditing(false);

  if (editing) {
    return (
      <li className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs text-gray-400">Phone</span>
        </div>
        <div className="flex items-center gap-2 pl-6">
          {/* react-phone-input-2 — flag dropdown + number input in one widget */}
          <div className="flex-1 [&_.react-tel-input_.form-control]:!h-7 [&_.react-tel-input_.form-control]:!w-full [&_.react-tel-input_.form-control]:!rounded [&_.react-tel-input_.form-control]:!border-primary/40 [&_.react-tel-input_.form-control]:!bg-transparent [&_.react-tel-input_.form-control]:!text-sm [&_.react-tel-input_.flag-dropdown]:!rounded-l [&_.react-tel-input_.flag-dropdown]:!border-primary/40 [&_.react-tel-input_.flag-dropdown]:!bg-gray-50 dark:[&_.react-tel-input_.flag-dropdown]:!bg-gray-800 dark:[&_.react-tel-input_.form-control]:!text-gray-100">
            <PhoneInput
              country="us"
              value={draft}
              onChange={(val) => setDraft(val)}
              inputProps={{ autoFocus: true }}
              enableSearch
              containerStyle={{ width: '100%' }}
            />
          </div>
          <button
            type="button"
            onClick={commit}
            title="Save phone"
            className="shrink-0 rounded bg-primary px-2 py-1 text-xs font-medium text-white hover:bg-primary/90"
          >
            Save
          </button>
          <button
            type="button"
            onClick={cancel}
            title="Cancel"
            className="shrink-0 rounded border border-gray-200 px-2 py-1 text-xs text-gray-500 hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800"
          >
            Cancel
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="group flex items-center gap-2.5">
      {icon}
      <span className="min-w-0 truncate">
        {isSaving ? (
          <Loader2 className="size-3.5 animate-spin text-gray-400" />
        ) : value ? (
          value
        ) : (
          <span className="italic text-gray-400 dark:text-gray-600">{placeholder}</span>
        )}
      </span>
      <button
        type="button"
        onClick={open}
        title="Edit phone"
        className="shrink-0 rounded p-0.5 text-gray-300 opacity-0 transition-opacity hover:text-primary group-hover:opacity-100 dark:text-gray-600"
      >
        <Pencil className="size-3.5" />
      </button>
    </li>
  );
};

/**
 * Right-hand "Contact" panel of the Conversation Workspace — the central
 * management area for the open conversation (conversation-management
 * actions live here rather than crowding the message thread's header, see
 * ../message-thread.tsx).
 *
 * Rebuilt against Chatwoot's own ContactPanel.vue (the reference this was
 * ported from) for structural parity: Contact Information, Assignment
 * (Agent/Team), Priority, Conversation Labels, Conversation Participants,
 * Conversation Attributes, and Add Note are all real, backend-wired
 * actions (see ../../../hooks/messenger/use-conversation-list.ts). Macros,
 * Linear issues, and Shopify orders are the reference's own third-party/
 * feature-toggle sections and are intentionally not ported. Contact-level
 * custom attributes, generic contact notes, "previous conversations by
 * this contact", and a conversation "pinned" flag are also intentionally
 * left out — none of those have any real backend support in inbox-api/
 * contact-api today (no models, no endpoints), and building fake UI for
 * them would be indistinguishable from the Macros section this panel used
 * to ship with, which is exactly what this rebuild removes.
 */
const getContactNameString = (name: any): string => {
  if (typeof name === 'string') return name;
  if (name && typeof name === 'object') {
    return [name.first, name.middle, name.last].filter(Boolean).join(' ') || 'Unknown';
  }
  return 'Unknown';
};

const ContactPanel = ({
  conversation,
  teams,
  chatLabels,
  onAddNoteClick,
  onAssigneeChange,
  onTeamChange,
  onPriorityChange,
  onAddLabel,
  onRemoveLabel,
  onCustomAttributesChange,
  participantUuids,
  onParticipantsChange,
  isParticipantsLoading,
  onClose,
  width,
  isDragging,
  isDesktop,
  handlePointerDown,
  handlePointerMove,
  endDrag,
  adjustWidth,
}: ContactPanelProps) => {
  const navigate = useNavigate();
  const [labelMenuOpen, setLabelMenuOpen] = useState(false);
  const [createLabelOpen, setCreateLabelOpen] = useState(false);
  const [participantMenuOpen, setParticipantMenuOpen] = useState(false);
  const { contact, assignee, team, labels, priority, customAttributes, csatRating, csatFeedback } =
    conversation;

  // Local optimistic state for immediate UI feedback on edits
  const [optimisticContact, setOptimisticContact] = useState(contact);

  useEffect(() => {
    setOptimisticContact(contact);
  }, [
    contact?.id,
    contact?.name,
    contact?.email,
    contact?.phone,
    contact?.company,
    contact?.location,
  ]);

  // ── Contact field inline-edit ──────────────────────────────────────────
  // const queryClient = useQueryClient();
  const { omniChannelData } = useSocketEvents();

  useEffect(() => {
    const isMatchingContact =
      String(omniChannelData?.contact?._id) === String(contact?.id) ||
      String(omniChannelData?.contact?.contact_uuid) === String(contact?.id);

    if (omniChannelData?.action === 'contact.updated' && isMatchingContact) {
      const dbContact = omniChannelData.contact;
      setOptimisticContact((prev) => ({
        ...prev,
        name: getContactNameString(dbContact.name),
        email: dbContact.contact?.email ?? prev.email,
        phone: dbContact.contact?.phone ?? prev.phone,
      }));
    }
  }, [omniChannelData, contact?.id]);

  const { mutate: saveContact, isPending: isSavingContact } = useMutation({
    mutationFn: upsertContact,
    onSuccess: () => {
      // Intentionally left blank: real-time updates are pushed via socket omni-channel event
      // directly from contact-api to avoid making unnecessary HTTP API refetch requests.
    },
  });

  /** Sends a minimal patch for a single contact field (email or phone).
   * The upsert endpoint requires name.first / name.last to be non-blank, so
   * we carry the existing display name through as the first/last split. */
  const handleContactFieldSave = (patch: { email?: string; phone?: string }) => {
    if (!contact?.id) return;
    const nameParts = getContactNameString(contact.name).trim().split(/\s+/);
    const first = nameParts[0] || 'Contact';
    const last = nameParts.slice(1).join(' ') || 'User';

    // contact-api's contact_uuid is a Mongo ObjectId. When contact-api never
    // resolved a real contact record for this conversation (see
    // lib/messenger/inbox-mappers.ts#mapConversation's `conv-<id>` fallback,
    // or a webhook that stored a widget/session UUID instead of the real
    // contact-api id), `contact.id` isn't a real one -- sending it as
    // contact_uuid makes ContactRepository#upsert 422 with "Invalid Contact
    // ID." before it even looks at email/phone. Omitting it here instead
    // takes upsert's create branch, so editing either field from a
    // conversation with no properly linked contact creates one instead of
    // failing outright.
    const isRealContactId = /^[0-9a-fA-F]{24}$/.test(contact.id);

    // Immediately update local UI
    setOptimisticContact((prev: any) => {
      const next = { ...prev, ...patch };

      saveContact({
        ...(isRealContactId ? { contact_uuid: contact.id } : {}),
        name: { first, last },
        contact: {
          email: next.email,
          phone: next.phone,
        },
      });

      return next;
    });
  };

  const directory = useUsersDirectory();
  const { user: currentUser } = useUser();
  // Agent dropdown options — every user in the company directory, mapped to
  // the {id,name} shape the mock's MOCK_AGENTS list used to hand-author.
  const agentOptions = (directory.users ?? []).map((u: any) => ({
    id: u.uuid,
    name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.uuid,
  }));

  // Conversation Participants can only be agents who actually have access
  // to this conversation's inbox — the backend enforces this
  // (ConversationParticipant#ensure_inbox_access, checked against
  // Inbox#member_uuids) and rejects anyone else with a 422, which used to
  // surface as a confusing "Failed to update participants" no matter who
  // you picked from the full, unfiltered company directory. Fetch this
  // inbox's real member list (Inbox#as_json already includes member_uuids,
  // see Api::InboxesController#show) and use it just for the "add
  // participant" list, so the dropdown can't offer a pick that will fail.
  const inboxMembersQuery = useQuery({
    queryKey: ['inbox-api', 'inbox-members', conversation.channelInboxId],
    queryFn: () => getInboxApiInbox(conversation.channelInboxId as string),
    enabled: Boolean(conversation.channelInboxId),
    staleTime: 60_000,
  });
  const inboxMemberUuids: string[] = inboxMembersQuery.data?.data?.data?.member_uuids ?? [];
  const isInboxMembersLoading = inboxMembersQuery.isLoading;
  // Already-added participants still resolve against the FULL directory
  // (agentOptions below), not this filtered list — someone can remain a
  // participant even after losing inbox access, and should still show a
  // real name/avatar rather than disappearing.
  const participantAgentOptions = agentOptions.filter((agent) =>
    inboxMemberUuids.includes(agent.id),
  );

  const priorityOption =
    PRIORITY_OPTIONS.find((opt) => opt.value === priority) ?? PRIORITY_OPTIONS[0];
  const teamOption = teams.find((opt) => opt.id === team) ?? null;

  const toggleLabel = (labelId: string) => {
    if (labels.includes(labelId)) {
      onRemoveLabel(labelId);
    } else {
      onAddLabel(labelId);
    }
  };

  const currentUserUuid: string | undefined = currentUser?.uuid;
  const participants = agentOptions.filter((agent) => participantUuids.includes(agent.id));
  const isSelfParticipant = Boolean(currentUserUuid && participantUuids.includes(currentUserUuid));

  const toggleParticipant = (agentId: string) => {
    const next = participantUuids.includes(agentId)
      ? participantUuids.filter((id) => id !== agentId)
      : [...participantUuids, agentId];
    onParticipantsChange(next);
  };

  // Same inbox-access rule ConversationParticipant#ensure_inbox_access
  // enforces backend-side (the "must have inbox access" 422 use-
  // conversation-list.ts's participantsMutation now rephrases). Already-
  // watching still resolves true so an agent who lost inbox access can
  // still un-watch, same reasoning as participantAgentOptions above.
  const canSelfWatch = Boolean(currentUserUuid) && (isSelfParticipant || inboxMemberUuids.includes(currentUserUuid!));

  const toggleSelfWatch = () => {
    if (!currentUserUuid || !canSelfWatch) return;
    toggleParticipant(currentUserUuid);
  };

  const attributeEntries = Object.entries(customAttributes ?? {});

  const setAttribute = (key: string, value: string) => {
    onCustomAttributesChange({ ...customAttributes, [key]: value });
  };

  const deleteAttribute = (key: string) => {
    const { [key]: _removed, ...rest } = customAttributes ?? {};
    onCustomAttributesChange(rest);
  };

  return (
    // Bug fix: this used to be `hidden ... lg:block` unconditionally, so
    // even after ContactPanelToggle was fixed to stay reachable below
    // `lg` (see ./contact-panel-toggle.tsx), toggling it there flipped
    // `isContactPanelOpen` but had nothing to show -- the floating pill
    // just repositioned itself against a panel width that didn't visibly
    // exist. Below `lg` this now renders as a full-bleed overlay on top
    // of the message thread instead (closed the same way the mobile
    // drill-down elsewhere in this workspace expects: the panel's own
    // close (X) button, see below) while `lg:static`/`lg:inset-auto`
    // hands positioning back to the normal desktop layout (a
    // `lg:relative` flex sibling sized by the drag-resize `width`, same
    // as before) once there's room for it alongside the thread.
    <div
      className="absolute inset-0 z-30 h-full min-h-0 lg:relative lg:inset-auto lg:z-auto lg:block lg:shrink-0"
      style={
        isDesktop
          ? { width, minWidth: CONTACT_PANEL_MIN_WIDTH, maxWidth: CONTACT_PANEL_MAX_WIDTH }
          : undefined
      }
    >
      {/* Drag handle -- the divider between the message thread and this
          panel. Sits on the panel's own left edge (mirroring the Chat
          sidebar's handle on its right edge, see
          ../chat-nav-column.tsx + use-chat-sidebar-width.ts), so dragging
          left grows the panel and dragging right shrinks it. Desktop-only,
          same as the panel itself; a thin hairline by default that grows a
          small pill grip on hover/drag. Arrow keys nudge it too once
          focused. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize contact panel"
        aria-valuenow={Math.round(width)}
        aria-valuemin={CONTACT_PANEL_MIN_WIDTH}
        aria-valuemax={CONTACT_PANEL_MAX_WIDTH}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            adjustWidth(16);
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            adjustWidth(-16);
          }
        }}
        className="group absolute top-0 -left-1.5 z-10 hidden h-full w-3 cursor-col-resize touch-none items-center justify-center focus:outline-none lg:flex"
      >
        <span
          className={cn(
            'h-full w-px bg-transparent transition-colors group-hover:bg-primary/40 group-focus-visible:bg-primary/40',
            isDragging && 'bg-primary/60',
          )}
        />
        <span
          className={cn(
            'absolute h-9 w-1 rounded-full bg-gray-300 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 dark:bg-gray-600',
            isDragging && 'bg-primary opacity-100',
          )}
        />
      </div>

      <aside className="flex h-full min-h-0 w-full flex-col border-l border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Contact</h2>
          <button
            type="button"
            onClick={onClose}
            title="Close contact panel"
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-primary transition-colors hover:bg-primary/10"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 no-scrollbar">
          {/* Contact header */}
          <div className="flex items-center gap-3">
            <CustomAvatar name={getContactNameString(optimisticContact.name)} size="56" showPresence={false} textClass="text-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate font-semibold text-gray-900 dark:text-gray-100">
                  {getContactNameString(optimisticContact.name)}
                </p>
                <button
                  type="button"
                  title="View in Directory"
                  onClick={() => navigate('/directory?view=external', { state: { openContactId: optimisticContact.id } })}
                  className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-300"
                >
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
              {teamLabel(team, teams) && (
                <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                  {teamLabel(team, teams)}
                </p>
              )}
            </div>
          </div>

          {/* Contact Information -- real contact-api fields (name/email/
              phone/company/location), display-only. contact-api's #upsert
              replaces the entire nested contact document on every save and
              its #detail response only exposes this flattened subset
              (address street/state/zip, profile gender/dob/title/webpage,
              social links are never sent to the client at all) -- editing
              here safely, without silently wiping fields this UI can't
              even show, isn't something the backend actually supports
              today, so this stays read-only rather than faking a "safe"
              edit form. */}
          <section>
            <SectionHeading>Contact Information</SectionHeading>
            <ul className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
              <EditableContactRow
                icon={<Mail className="size-4 shrink-0 text-gray-400" />}
                value={optimisticContact.email}
                inputType="email"
                placeholder="Not Available"
                onSave={(val) => handleContactFieldSave({ email: val })}
                isSaving={isSavingContact}
              />
              <EditablePhoneRow
                icon={<Phone className="size-4 shrink-0 text-gray-400" />}
                value={optimisticContact.phone}
                placeholder="Not Available"
                onSave={(val) => handleContactFieldSave({ phone: val })}
                isSaving={isSavingContact}
              />
              {optimisticContact.company && (
                <li className="flex items-center gap-2.5">
                  <Building2 className="size-4 shrink-0 text-gray-400" />
                  <span className="truncate">{optimisticContact.company}</span>
                </li>
              )}
              {optimisticContact.location && (
                <li className="flex items-center gap-2.5">
                  <MapPin className="size-4 shrink-0 text-gray-400" />
                  <span className="truncate">{optimisticContact.location}</span>
                </li>
              )}
            </ul>
          </section>

          {/* Assignment */}
          <section className="space-y-3">
            <SectionHeading>Assignment</SectionHeading>

            <SelectField
              label="Agent"
              trigger={
                <span className="flex min-w-0 items-center gap-2">
                  <Users className="size-4 shrink-0 text-gray-400" />
                  <span className="truncate">{assignee ? assignee.name : 'Unassigned'}</span>
                </span>
              }
            >
              <DropdownMenuItem
                onClick={() => onAssigneeChange(null)}
                className="flex cursor-pointer items-center justify-between gap-6"
              >
                Unassigned
                {!assignee && <Check className="size-3.5 text-primary" />}
              </DropdownMenuItem>
              {agentOptions.map((agent) => (
                <DropdownMenuItem
                  key={agent.id}
                  onClick={() => onAssigneeChange(agent)}
                  className="flex cursor-pointer items-center justify-between gap-6"
                >
                  {agent.name}
                  {assignee?.id === agent.id && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
            </SelectField>

            <SelectField
              label="Team"
              trigger={<span className="truncate">{teamOption?.name ?? 'Unassigned'}</span>}
            >
              <DropdownMenuItem
                onClick={() => onTeamChange(null)}
                className="flex cursor-pointer items-center justify-between gap-6"
              >
                Unassigned
                {!team && <Check className="size-3.5 text-primary" />}
              </DropdownMenuItem>
              {teams.map((opt) => (
                <DropdownMenuItem
                  key={opt.id}
                  onClick={() => onTeamChange(opt.id)}
                  className="flex cursor-pointer items-center justify-between gap-6"
                >
                  {opt.name}
                  {team === opt.id && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
            </SelectField>
          </section>

          {/* Priority */}
          <section>
            <SectionHeading>Priority</SectionHeading>
            <SelectField
              trigger={
                <span className="flex items-center gap-2">
                  <PriorityIcon priority={priority} className="h-3.5 w-4" />
                  {priorityOption.label}
                </span>
              }
            >
              {PRIORITY_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.label}
                  onClick={() => onPriorityChange(opt.value)}
                  className="flex cursor-pointer items-center justify-between gap-6"
                >
                  <span className="flex items-center gap-2">
                    <PriorityIcon priority={opt.value} className="h-3.5 w-4" />
                    {opt.label}
                  </span>
                  {priority === opt.value && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
            </SelectField>
          </section>

          {/* Conversation Labels */}
          <section>
            <SectionHeading>Conversation Labels</SectionHeading>
            <div className="flex flex-wrap items-center gap-1.5">
              {labels.map((labelId) => {
                const labelMeta = chatLabels.find((l) => l.id === labelId);
                return (
                  <span
                    key={labelId}
                    className="flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 py-1 pr-1 pl-2 text-xs font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                  >
                    {labelMeta?.color && (
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: labelMeta.color }}
                      />
                    )}
                    {labelDisplay(labelId, chatLabels)}
                    <button
                      type="button"
                      onClick={() => toggleLabel(labelId)}
                      title={`Remove ${labelDisplay(labelId, chatLabels)}`}
                      className="rounded-full p-0.5 hover:bg-gray-200 dark:hover:bg-gray-700"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                );
              })}

              <DropdownMenu open={labelMenuOpen} onOpenChange={setLabelMenuOpen}>
                <DropdownMenuTrigger className="flex items-center gap-1 rounded-md border border-dashed border-gray-300 px-2 py-1 text-xs font-medium text-gray-500 hover:border-gray-400 hover:text-gray-700 dark:border-gray-600 dark:text-gray-400 dark:hover:text-gray-200">
                  <Plus className="size-3" />
                  Add
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {chatLabels.length === 0 && (
                    <div className="px-2 py-1.5 text-xs text-gray-400">No labels yet</div>
                  )}
                  {chatLabels.map((label) => (
                    <DropdownMenuCheckboxItem
                      key={label.id}
                      checked={labels.includes(label.id)}
                      onSelect={(event) => event.preventDefault()}
                      onCheckedChange={() => toggleLabel(label.id)}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="block size-2.5 rounded-full"
                          style={{ backgroundColor: label.color }}
                        />
                        {label.name}
                      </span>
                    </DropdownMenuCheckboxItem>
                  ))}
                  {chatLabels.length > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuItem
                    className="gap-2"
                    onSelect={(event) => {
                      // Keep the picker open behind the dialog instead of
                      // Radix closing it on select -- same pattern the
                      // checkbox items above use, so the new label (once
                      // created) is still visible to pick without
                      // reopening this menu.
                      event.preventDefault();
                      setLabelMenuOpen(false);
                      setCreateLabelOpen(true);
                    }}
                  >
                    <Plus className="size-3.5 text-gray-400" />
                    Create new label
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </section>

          <CreateLabelDialog open={createLabelOpen} onClose={() => setCreateLabelOpen(false)} />

          {/* CSAT -- Conversation#csat_rating/#csat_feedback (delegates to
              the has_one :csat_survey_response association) on inbox-api.
              Both null until the customer actually submits the
              post-resolution rating survey CsatSurveyService sends, so
              the whole section stays hidden until there's something to
              show rather than rendering an empty "not rated yet" row on
              every conversation. */}
          {csatRating != null && (
            <section>
              <SectionHeading>CSAT</SectionHeading>
              <div className="space-y-1.5 rounded-lg border border-gray-200 p-2 dark:border-gray-700">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={cn(
                        'size-4',
                        star <= csatRating
                          ? 'fill-amber-400 text-amber-400'
                          : 'fill-transparent text-gray-300 dark:text-gray-600',
                      )}
                    />
                  ))}
                  <span className="ml-1 text-sm font-medium text-gray-700 dark:text-gray-200">
                    {csatRating} / 5
                  </span>
                </div>
                {csatFeedback && (
                  <p className="text-sm whitespace-pre-wrap text-gray-600 dark:text-gray-400">
                    &ldquo;{csatFeedback}&rdquo;
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Conversation Participants ("watchers") -- Api::Conversations::
              ParticipantsController, matching the reference's
              ConversationParticipant.vue. Anyone watching gets mentioned/
              notified on this conversation without being the assignee. */}
          <section>
            <SectionHeading>Conversation Participants</SectionHeading>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                {participants.length > 0 ? (
                  <div className="flex -space-x-2">
                    {participants.slice(0, 5).map((agent) => (
                      <div
                        key={agent.id}
                        title={agent.name}
                        className="ring-2 ring-white dark:ring-gray-900 rounded-full"
                      >
                        <CustomAvatar
                          name={agent.name}
                          size="28"
                          showPresence={false}
                          textClass="text-[11px] leading-none"
                        />
                      </div>
                    ))}
                    {participants.length > 5 && (
                      <span className="flex size-7 items-center justify-center rounded-full bg-gray-100 text-[11px] font-medium text-gray-600 ring-2 ring-white dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-900">
                        +{participants.length - 5}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-sm text-gray-500 dark:text-gray-400">
                    {isParticipantsLoading ? <Loader variant="blue" size="xs" /> : 'No participants yet'}
                  </span>
                )}

                <DropdownMenu open={participantMenuOpen} onOpenChange={setParticipantMenuOpen}>
                  <DropdownMenuTrigger
                    title="Add participants"
                    className="flex size-7 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
                  >
                    <UserPlus className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-64 overflow-y-auto">
                    {isInboxMembersLoading ? (
                      <div className="px-2 py-1.5 text-xs text-gray-400">Loading agents…</div>
                    ) : participantAgentOptions.length === 0 ? (
                      <div className="px-2 py-1.5 text-xs text-gray-400">
                        No agents with access to this inbox
                      </div>
                    ) : null}
                    {participantAgentOptions.map((agent) => (
                      <DropdownMenuCheckboxItem
                        key={agent.id}
                        checked={participantUuids.includes(agent.id)}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={() => toggleParticipant(agent.id)}
                      >
                        {agent.name}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <button
                type="button"
                onClick={toggleSelfWatch}
                disabled={!canSelfWatch}
                title={canSelfWatch ? undefined : "You don't have access to this conversation's inbox"}
                className="text-xs font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSelfParticipant ? 'Stop watching this conversation' : 'Watch this conversation'}
              </button>
            </div>
          </section>

          {/* Conversation Attributes -- free-form key/value pairs stored on
              the conversation itself (jsonb custom_attributes column),
              matching the reference's per-conversation CustomAttributes
              section (attribute-type="conversation_attribute" in
              ConversationInfo.vue) minus its typed-attribute-definition
              layer, which this backend has no model for. */}
          <section>
            <SectionHeading>
              <span className="flex items-center gap-1.5">
                <Tag className="size-3 shrink-0" />
                Conversation Attributes
              </span>
            </SectionHeading>
            <div className="space-y-1.5">
              {attributeEntries.map(([key, value]) => (
                <AttributeRow
                  key={key}
                  attrKey={key}
                  value={value}
                  onChange={(newValue) => setAttribute(key, newValue)}
                  onDelete={() => deleteAttribute(key)}
                />
              ))}
              <AddAttributeRow onAdd={setAttribute} />
            </div>
          </section>

          {/* Actions */}
          <section>
            <SectionHeading>Actions</SectionHeading>
            <button
              type="button"
              onClick={onAddNoteClick}
              className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              <StickyNote className="size-4 shrink-0 text-gray-400" />
              Add Note
            </button>
          </section>
        </div>
      </aside>
    </div>
  );
};

export default ContactPanel;
