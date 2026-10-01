# Trimmed from Floatchat-web-app's app/models/conversation.rb. Columns
# match Chatwoot's real `conversations` table (plan §1/§3): `account_id`
# -> `company_uuid`, `contact_id` -> `contact_uuid` (contact-api owns
# Contacts, not this service), `assignee_id` -> `assignee_uuid` (a
# default-api User uuid, plan §3a). `team_id` is now a real FK into this
# service's own `teams` table (Teams are in scope, see Team model).
# `campaign_id` stays an inert nullable column rather than dropped, since
# Campaigns aren't in scope but may be wired up later without a schema
# change. `sla_policy_id` is no longer inert: SLA policies/sessions/
# breach logging (SlaPolicy/SlaSession/SlaMetricLog, `bin/rails
# sla:evaluate`) are now built -- see #handle_sla_policy_assignment,
# #finalize_sla_session_on_resolve, and each model's own header comment.
#
# Concerns Chatwoot mixes in here that are NOT carried over: LlmFormattable
# (Captain AI, out of scope). AssignmentHandler/AssigneeActivityMessageHandler
# (manual assignment + the assignment activity message) and
# AutoAssignmentHandler (round-robin auto-assignment, gap-audit 1.2b) ARE
# carried over, inlined below rather than as separate concerns/jobs (plan
# "exact functionality" push) — see #assign_agent!/#assign_team!, the
# after_commit activity-message callback, and #run_auto_assignment.
class Conversation < ApplicationRecord
  self.table_name = "conversations"

  STATUSES = { open: 0, resolved: 1, pending: 2, snoozed: 3 }.freeze
  enum status: STATUSES

  belongs_to :inbox
  belongs_to :contact_inbox, optional: true
  belongs_to :team, optional: true
  belongs_to :sla_policy, optional: true
  has_one :sla_session, dependent: :destroy
  has_one :csat_survey_response, dependent: :destroy
  has_many :messages, dependent: :destroy_async
  has_many :conversation_labels, dependent: :destroy
  has_many :labels, through: :conversation_labels
  has_many :conversation_participants, dependent: :destroy
  has_many :mentions, dependent: :destroy

  validates :company_uuid, presence: true
  validates :inbox_id, presence: true
  validates :uuid, presence: true, uniqueness: true
  validates :display_id, presence: true, uniqueness: { scope: :company_uuid }

  before_validation :set_uuid, on: :create
  before_validation :set_display_id, on: :create
  before_validation :set_last_activity_at, on: :create
  before_validation :set_waiting_since, on: :create
  before_validation :set_default_sla_policy_from_inbox, on: :create

  before_save :ensure_assignee_is_from_team, if: :team_id_changed?
  before_save :ensure_snooze_until_reset
  # Notification subsystem integration -- Chatwoot: Conversation#notify_conversation_creation,
  # an unconditional after_create_commit there too. Fires EventPublisher.notify_conversation_created,
  # which is a no-op if the inbox has no members (see that method's own guard).
  after_create_commit :notify_all_inbox_members_of_creation
  # Chatwoot: Conversation#notifiable_assignee_change? (a real assignee, not
  # a self-assignment) gating NotificationListener#assignee_changed.
  after_commit :notify_new_assignee,
               if: -> { saved_change_to_assignee_uuid? && assignee_uuid.present? && !self_assigned? }
  after_commit :create_assignment_activity_message,
               if: -> { saved_change_to_assignee_uuid? || saved_change_to_team_id? }
  after_commit :create_priority_change_activity, if: :saved_change_to_priority?
  after_commit :create_status_change_activity, if: :saved_change_to_status?
  after_commit :clear_waiting_since_on_resolve, if: -> { saved_change_to_status? && resolved? }
  after_commit :trigger_csat_survey, if: -> { saved_change_to_status? && resolved? }
  after_commit :finalize_sla_session_on_resolve, if: -> { saved_change_to_status? && resolved? }
  after_commit :handle_sla_policy_assignment, if: :saved_change_to_sla_policy_id?
  after_commit :create_sla_policy_change_activity, if: :saved_change_to_sla_policy_id?
  after_save :run_auto_assignment

  # Transient, not persisted. Chatwoot's assignment activity message quotes
  # Current.user.name for the acting agent and assignee&.name for the
  # target agent — both trivial local lookups there because Users live in
  # Chatwoot's own DB. inbox-api has no local Users table (plan §3a: Users
  # are owned by default-api), so it cannot resolve an arbitrary
  # assignee_uuid to a display name by itself. Rather than silently
  # degrading assignment messages to raw uuids, the assignment endpoint
  # accepts the human names from the caller (which already has a
  # company-scoped agent directory from default-api to drive the assignee
  # picker) and stashes them here for the after_commit callback to read.
  # actor_name falls back to Current.user_name (the authenticated caller)
  # and target_name falls back to the bare uuid — see
  # #create_assignee_change_activity.
  attr_accessor :assigning_actor_name, :assigning_target_name

  # Set by Message#reopen_conversation! right before it calls #open! so
  # that specific, automatic reopen (a customer's reply landing on a
  # snoozed/resolved conversation, attributed to nobody -- Current.user
  # is blank in that context, hence "...by System") doesn't post a
  # "Conversation reopened by System" activity bubble. Deliberately
  # narrow: a manual reopen (the agent's Resolve-dropdown / toggle_status,
  # both going through Api::ConversationsController#update_status) never
  # sets this, so that one still shows its own "...by <Agent>" message
  # exactly as before.
  attr_accessor :skip_status_change_activity

  def update_last_activity!
    touch(:last_activity_at)
  end

  # Frontend fallback name for opaque-id channels (Facebook Messenger/
  # Instagram/Telegram) contact-api can't create a real contact for -- see
  # ContactInbox#display_name's migration comment and
  # MessengerWebhookProcessing#messenger_sender_display_name for where
  # this gets populated. nil for every other channel/whenever no name was
  # ever resolved (falls straight through to whatever the frontend already
  # does with a blank contact name -- this only adds a value where there
  # was none before, never overrides contact-api's own real lookup).
  PHONE_KEYED_CHANNEL_TYPES = %w[
    Channel::RcsInfobip Channel::WhatsappInfobip Channel::Whatsapp Channel::Sms Channel::TwilioSms
  ].freeze

  # Falls back to the sender's phone number for phone-keyed channels
  # (RCS/WhatsApp/SMS) -- same as Floatchat-web-app, which names a
  # phone-only contact after its number -- so a conversation never shows
  # "Unknown Contact" when the number is known locally, even if the
  # contact-api lookup misses.
  def contact_display_name
    name = contact_inbox&.display_name
    return name if name.present?
    return nil unless PHONE_KEYED_CHANNEL_TYPES.include?(inbox&.channel_type)

    raw = contact_inbox&.source_id.to_s.sub(/\Awhatsapp:/, "")
    digits = raw.gsub(/\D/, "")
    digits.length.between?(7, 15) ? "+#{digits}" : nil
  end

  def mark_first_reply!
    return if first_reply_created_at.present?

    update_column(:first_reply_created_at, Time.current)
  end

  # Chatwoot: Conversations::AssignmentService#assign_agent. AgentBot
  # assignment is out of scope (agent bots aren't ported).
  def assign_agent!(assignee_uuid, actor_name: nil, target_name: nil)
    self.assigning_actor_name = actor_name.presence || Current.user_name
    self.assigning_target_name = target_name
    update!(assignee_uuid: assignee_uuid.presence)
  end

  # Chatwoot: Conversations::AssignmentsController#set_team.
  def assign_team!(team, actor_name: nil)
    self.assigning_actor_name = actor_name.presence || Current.user_name
    update!(team_id: team&.id)
  end

  def self_assigned?
    assignee_uuid.present? && assignee_uuid == Current.user_uuid
  end

  def participant_uuids
    conversation_participants.pluck(:user_uuid)
  end

  # Chatwoot: Conversation#unread_messages/#assignee_unread_messages/
  # #unread_incoming_messages (gap-audit 1.3). "agent_last_seen_at" is the
  # generic "whoever's viewing this conversation" watermark (any agent);
  # "assignee_last_seen_at" is specific to the assigned agent.
  def unread_messages
    agent_last_seen_at.present? ? messages.created_since(agent_last_seen_at) : messages
  end

  def assignee_unread_messages
    assignee_last_seen_at.present? ? messages.created_since(assignee_last_seen_at) : messages
  end

  def unread_incoming_messages
    unread_messages.where(company_uuid: company_uuid).incoming.last(10)
  end

  def unread_count
    unread_incoming_messages.count
  end

  # Chatwoot: Conversation#last_non_activity_message, trimmed to just what
  # the Conversation List row preview needs. Skips `activity`-type system
  # messages ("marked as resolved by ...", "assigned to ...") the same way
  # Chatwoot's own list preview does, but includes private notes (flagged
  # via `private:` below, rendered with a lock icon on the frontend) since
  # Chatwoot's list does too -- it's the agent's own inbox, not a
  # customer-facing view. Same per-conversation query shape #unread_count
  # above already runs from this same #index action (CONVERSATION_JSON_OPTS
  # methods list) -- a bounded 25-row-page N+1 already accepted there, not
  # a new class of problem.
  def last_message_summary
    message = messages.where.not(message_type: :activity).order(created_at: :desc).first
    return nil unless message

    content = message.content.presence || (message.attachments.any? ? "\u{1F4CE} Attachment" : "")
    {
      content: content.to_s.truncate(140),
      outgoing: message.outgoing?,
      private: message.private?,
    }
  end

  # New (CSAT agent-side visibility fix): the agent side has never had any
  # way to see a customer's CSAT rating/feedback -- CsatSurveyService sends
  # the survey message and Api::CsatResponsesController records the
  # response, but nothing surfaced it back onto the conversation JSON the
  # frontend actually reads (CONVERSATION_JSON_OPTS's `methods:` list).
  # These two delegate to the `has_one :csat_survey_response` association
  # above, same delegation pattern as #unread_count/#last_message_summary,
  # and return nil when no response has been submitted yet (most
  # conversations, and any conversation with csat_survey_enabled off).
  def csat_rating
    csat_survey_response&.rating
  end

  def csat_feedback
    csat_survey_response&.feedback_message
  end

  # Chatwoot: Conversation#toggle_status/#toggle_priority — the
  # no-explicit-status-param branch of the update_status endpoint below.
  def toggle_status
    self.status = open? ? :resolved : :open
    self.status = :open if pending? || snoozed?
    save
  end

  def toggle_priority(priority = nil)
    self.priority = priority.presence
    save
  end

  # Chatwoot: ConversationMuteHelpers#mute!/#unmute!/#muted?, adapted —
  # see the muted_at migration's header comment for why this is a local
  # per-conversation flag rather than a contact-wide block. `resolved!`
  # still happens first, matching Chatwoot's mute!, since muting is meant
  # to also close out the conversation, not just silence it.
  def mute!
    return if contact_uuid.blank?

    resolved!
    update_column(:muted_at, Time.current)
    create_muted_message
  end

  def unmute!
    return if contact_uuid.blank?

    update_column(:muted_at, nil)
    create_unmuted_message
  end

  def muted?
    muted_at.present?
  end

  # Public (unlike the rest of this model's activity-message helpers) so
  # ConversationLabel's after_create_commit/after_destroy_commit hooks can
  # post a label-change activity message onto this conversation without
  # duplicating the messages.create! plumbing here.
  def create_activity_message!(content)
    message = messages.create!(
      company_uuid: company_uuid,
      inbox_id: inbox_id,
      message_type: :activity,
      content: content
    )
    # Every other message-creation path in this app (incoming messages,
    # greeting/out-of-office/email-collect templates -- see message.rb)
    # broadcasts EventPublisher.message_created + a webhook right after
    # `create!`. This one never did, so an activity message created off
    # the request/response cycle that made it (e.g. #reopen_conversation!
    # firing from a customer's incoming message, a background job, or any
    # other automatic status/assignment change) had no way to reach an
    # agent who wasn't already viewing this exact conversation -- their
    # only lifeline was the 4s poll while it stayed selected. Broadcasting
    # here matches every sibling path and fixes that for all activity
    # messages (status/assignment/priority/mute/label), not just reopen.
    EventPublisher.message_created(message)
    WebhookDeliveryService.deliver("message_created", message.as_json, company_uuid: message.company_uuid, inbox_id: message.inbox_id)
    message
  end

  private

  def set_uuid
    self.uuid ||= SecureRandom.uuid
  end

  def set_last_activity_at
    self.last_activity_at ||= Time.current
  end

  # Chatwoot: Conversation#ensure_waiting_since (gap-audit §2). A new
  # conversation starts "waiting on an agent" from the moment it's
  # created.
  def set_waiting_since
    self.waiting_since ||= created_at || Time.current
  end

  # Inbox-default SLA policy inheritance (see the sla_policy_id-on-inboxes
  # migration's header comment for the design decision writeup): a new
  # conversation created without an explicit sla_policy_id inherits its
  # inbox's default, matching Chatwoot's real behavior. A caller that
  # passes sla_policy_id explicitly on create always wins; this only
  # fills a blank.
  def set_default_sla_policy_from_inbox
    self.sla_policy_id ||= inbox&.sla_policy_id
  end

  # display_id is a per-company sequential number, the way Chatwoot's is
  # per-account. No cross-request lock here (plan-scaffold simplification)
  # — the unique index on (company_uuid, display_id) below turns a race
  # into a retried INSERT rather than a silent duplicate; a Postgres
  # sequence per company is the production-grade fix if contention shows
  # up in practice.
  def set_display_id
    return if display_id.present?

    max = Conversation.where(company_uuid: company_uuid).maximum(:display_id) || 0
    self.display_id = max + 1
  end

  # Chatwoot: AssignmentHandler#ensure_assignee_is_from_team /
  # #validate_current_assignee_team. When a conversation is (re)assigned to
  # a team, an assignee who isn't a member of that team gets cleared —
  # membership here is this service's own `team_members` table (Teams are
  # in scope, unlike the auto-assign-from-team-capacity half of Chatwoot's
  # version, which depends on AutoAssignment::AgentAssignmentService /
  # gap-audit 1.2b and isn't ported).
  def ensure_assignee_is_from_team
    return if assignee_uuid.blank? || team_id.blank?

    self.assignee_uuid = nil unless TeamMember.exists?(team_id: team_id, user_uuid: assignee_uuid)
  end

  # Chatwoot: Conversation#ensure_snooze_until_reset. A conversation
  # leaving "snoozed" (resolved/pending/reopened) always drops its
  # snoozed_until — it shouldn't silently reappear as snoozed later.
  def ensure_snooze_until_reset
    self.snoozed_until = nil unless snoozed?
  end

  # Chatwoot: Conversation#handle_resolved_status_change (gap-audit §2).
  # A resolved conversation isn't "waiting" on anyone any more.
  def clear_waiting_since_on_resolve
    update_column(:waiting_since, nil)
  end

  # New follow-up task (SLA session lifecycle): fires on the same
  # "status just changed to resolved" after_commit as
  # #clear_waiting_since_on_resolve/#trigger_csat_survey above. Looks the
  # session up fresh (SlaSession.find_by) rather than through the
  # `has_one :sla_session` association's memoized cache, since that
  # association may have been read (and cached as nil) earlier in the
  # same request/transaction before a session existed. A conversation
  # with no sla_policy_id -- and so no session -- is a no-op here.
  def finalize_sla_session_on_resolve
    SlaSession.find_by(conversation_id: id)&.finalize!
  end

  # New follow-up task (see CsatSurveyService's header comment): fires on
  # the same "status just changed to resolved" after_commit as
  # #clear_waiting_since_on_resolve above. All the actual gating —
  # inbox.csat_survey_enabled?, not-already-sent, the label-based
  # survey_rules filter — lives in CsatSurveyService, not here, matching
  # how #run_auto_assignment below delegates to AgentAssignmentService
  # rather than inlining its logic.
  def trigger_csat_survey
    CsatSurveyService.new(conversation: self).perform
  end

  # Chatwoot: Conversation#handle_sla_policy_assignment -- same trigger
  # name as Chatwoot's real one. Creates the one-per-conversation
  # SlaSession the moment sla_policy_id is set (whether by an explicit
  # PATCH .../sla_policy call or by #set_default_sla_policy_from_inbox on
  # create) -- queried directly (SlaSession.exists?) rather than through
  # the `has_one :sla_session` association for the same stale-cache
  # reason as #finalize_sla_session_on_resolve above. A conversation
  # whose sla_policy_id is cleared (set back to nil) does NOT destroy the
  # existing session here -- the session's own history (any breaches
  # already logged) is left intact rather than silently discarded; only
  # a brand-new non-blank sla_policy_id with no existing session creates
  # one. Chatwoot's real version also re-evaluates the session's due-at
  # timestamps whenever the policy actually changes (not just assigned
  # for the first time) -- out of scope here, since this pass has no
  # due-at columns to recompute (see sla.rake's own elapsed-time
  # approach instead of precomputed deadlines).
  def handle_sla_policy_assignment
    return if sla_policy_id.blank?
    return if SlaSession.exists?(conversation_id: id)

    SlaSession.create!(company_uuid: company_uuid, conversation_id: id, sla_policy_id: sla_policy_id)
  end

  # New activity message, following the exact same
  # previous_changes-diffing pattern as #create_priority_change_activity
  # below. Fires on every sla_policy_id change (assigned/changed/removed),
  # separately from #handle_sla_policy_assignment above (session creation
  # and activity wording are independent concerns, same as how
  # #create_assignment_activity_message and session-adjacent work stay
  # separate elsewhere on this model).
  # Guarded the same way #create_status_change_activity is (see that
  # method's own comment for the full cascade writeup) -- creating this
  # activity message touches this Conversation instance again via
  # Message's `belongs_to :conversation, touch: :last_activity_at`,
  # which re-fires every after_commit on this instance including this
  # one, and `previous_changes["sla_policy_id"]` is still populated on
  # the re-entrant call, so without this flag the recursion would repeat
  # indefinitely (same failure mode as the resolve-status cascade, just
  # for this field instead).
  def create_sla_policy_change_activity
    return if @creating_sla_policy_change_activity

    old_id, new_id = previous_changes["sla_policy_id"]
    return if old_id.blank? && new_id.blank?

    actor = Current.user_name.presence || "System"
    policy_name = sla_policy&.name || new_id
    content =
      if old_id.blank?
        "#{actor} added #{policy_name} SLA policy to this conversation"
      elsif new_id.blank?
        "#{actor} removed the SLA policy from this conversation"
      else
        "#{actor} changed the SLA policy to #{policy_name}"
      end

    @creating_sla_policy_change_activity = true
    begin
      create_activity_message!(content)
    ensure
      @creating_sla_policy_change_activity = false
    end
  end

  # Chatwoot: AssignmentHandler#process_assignment_activities +
  # AssigneeActivityMessageHandler + TeamActivityMessageHandler, inlined
  # (no ActivityMessageJob/Sidekiq — see plan's documented deviation on
  # background jobs). Wording matches Floatchat-web-app's
  # config/locales/en.yml conversations.activity.assignee/team keys.
  # Guarded the same way #create_status_change_activity is (see that
  # method's own comment for the full cascade writeup, live-observed
  # there for status and reproduced live here for priority/this method
  # too — website-widget-consolidation contact-panel verification pass):
  # #create_assignee_change_activity/#create_team_change_activity below
  # call #create_activity_message!, which touches this Conversation
  # instance again and re-fires this exact after_commit, and
  # saved_change_to_assignee_uuid?/saved_change_to_team_id? are both
  # still true on the re-entrant call. Without this flag, every agent/
  # team assignment would fan out into runaway duplicate activity rows
  # AND duplicate EventPublisher/WebhookDeliveryService fan-out (the
  # bug isn't only about extra chat-log noise -- it double-delivers
  # outbound webhooks and events every recursion too).
  def create_assignment_activity_message
    return if @creating_assignment_activity_message

    @creating_assignment_activity_message = true
    begin
      EventPublisher.conversation_assignee_changed(self)
      # Phase 7, task #6 — outbound webhook fan-out, wired in alongside
      # EventPublisher (see WebhookDeliveryService's header comment: same
      # call sites, two independent side effects).
      WebhookDeliveryService.deliver(
        "conversation_assignee_changed",
        { id: id, uuid: uuid, assignee_uuid: assignee_uuid, team_id: team_id },
        company_uuid: company_uuid, inbox_id: inbox_id
      )
      if saved_change_to_assignee_uuid?
        create_assignee_change_activity
      elsif saved_change_to_team_id?
        create_team_change_activity
      end
    ensure
      @creating_assignment_activity_message = false
      self.assigning_actor_name = nil
      self.assigning_target_name = nil
    end
  end

  def create_assignee_change_activity
    actor = assigning_actor_name.presence || "System"
    content =
      if assignee_uuid.blank?
        "Conversation unassigned by #{actor}"
      elsif self_assigned?
        "#{actor} self-assigned this conversation"
      else
        "Assigned to #{assigning_target_name.presence || assignee_uuid} by #{actor}"
      end
    create_activity_message!(content)
  end

  def notify_all_inbox_members_of_creation
    EventPublisher.notify_conversation_created(self)
  end

  def notify_new_assignee
    # Same touch/after_commit redelivery this file's other after_commit
    # callbacks already guard against (see #create_status_change_activity's
    # long writeup): creating the assignment activity message (the OTHER
    # callback this same assignee change triggers) touches this Conversation
    # again via Message's `belongs_to :conversation, touch:`, redelivering
    # this after_commit with an identical, already-handled
    # saved_changes["assignee_uuid"] -- live-observed as this firing twice
    # per real assignment.
    return if @notified_assignee_for == saved_changes["assignee_uuid"]

    @notified_assignee_for = saved_changes["assignee_uuid"]
    EventPublisher.notify_conversation_assignment(self)
  end

  def create_team_change_activity
    actor = assigning_actor_name.presence || "System"
    content =
      if team_id.present?
        "Assigned to #{team&.name} by #{actor}"
      else
        "Unassigned from team by #{actor}"
      end
    create_activity_message!(content)
  end

  # Chatwoot: PriorityActivityMessageHandler#priority_change_activity.
  # Wording matches Floatchat-web-app's config/locales/en.yml
  # conversations.activity.priority keys. Same Users-table limitation as
  # the assignee activity message (plan §3a): the actor is whoever's
  # Current.user_name is at write time, falling back to "System".
  # Guarded the same way #create_status_change_activity is (see that
  # method's own comment for the full cascade writeup). Live-observed
  # during the contact-panel Priority control's live verification: a
  # single PATCH /api/conversations/:id/priority call produced 195
  # duplicate "set the priority to urgent" activity rows in under a
  # second, via the exact same touch/after_commit recursion the status
  # fix already breaks -- this callback just never got the same guard.
  def create_priority_change_activity
    return if @creating_priority_change_activity

    old_priority, new_priority = previous_changes["priority"]
    return if old_priority.blank? && new_priority.blank?

    actor = Current.user_name.presence || "System"
    content =
      if old_priority.present? && new_priority.present?
        "#{actor} changed the priority from #{old_priority} to #{new_priority}"
      elsif new_priority.present?
        "#{actor} set the priority to #{new_priority}"
      else
        "#{actor} removed the priority"
      end

    @creating_priority_change_activity = true
    begin
      create_activity_message!(content)
    ensure
      @creating_priority_change_activity = false
    end
  end

  # New follow-up (this task): Conversation posted assignee/team/priority/
  # mute activity messages already, but never one for a plain status
  # change (open<->resolved/pending/snoozed). Wording matches this
  # model's existing activity-message style. No assigning_actor_name-style
  # override here (that attr is assignment-specific, see its own comment
  # above) — actor is always Current.user_name, same fallback the priority
  # activity message above already uses.
  # Guarded against a real, observed cascade (found live during
  # website-widget-consolidation Step 3 end-conversation verification):
  # creating this activity message (via #create_activity_message! ->
  # messages.create!) touches this same Conversation instance again
  # (Message's `belongs_to :conversation, touch: :last_activity_at`),
  # and that re-commit re-fires this after_commit's
  # `if: :saved_change_to_status?` guard against this instance's tracked
  # changes, recursively re-invoking this exact method -- observed as
  # 341 duplicate "marked as resolved" activity rows created in ~1.3s
  # from a single resolve action (e.g. the Website widget's End Chat
  # button, or the agent Resolve button). A per-instance re-entrancy
  # flag breaks the cascade at its exact recursion point without having
  # to fight Rails' touch/after_commit internals directly, and without
  # changing behavior for the normal, single-fire case.
  def create_status_change_activity
    return if @creating_status_change_activity
    return if skip_status_change_activity
    # Follow-up to the recursion writeup above: that flag only breaks
    # *synchronous* recursion (this method calling back into itself while
    # still on the stack). It does nothing against a *later*, sibling
    # after_create_commit callback on the same incoming Message (e.g.
    # #send_email_collect_message!/#send_greeting_message!, which each do
    # their own `conversation.messages.create!`) touching this same
    # Conversation instance again after the flag has already been reset.
    # Each such touch can redeliver this after_commit with an identical,
    # stale `saved_changes["status"]` from the original transition (Rails
    # doesn't reliably clear it on a plain `touch`), which re-passes the
    # `if: :saved_change_to_status?` guard and used to write one more
    # duplicate row per sibling callback -- live-observed as 2-3 duplicate
    # "Conversation reopened by System" activity messages from a single
    # incoming reply reopening a snoozed conversation. Remembering the
    # exact transition tuple already handled (rather than resetting after
    # every firing) skips those redeliveries without blocking a genuinely
    # new status change later in this instance's lifetime.
    return if @status_change_activity_created_for == saved_changes["status"]

    actor = Current.user_name.presence || "System"
    content =
      case status.to_sym
      when :resolved then "Conversation marked as resolved by #{actor}"
      when :open then "Conversation reopened by #{actor}"
      when :snoozed then "Conversation snoozed by #{actor}"
      when :pending then "Conversation marked as pending by #{actor}"
      end
    return unless content

    @creating_status_change_activity = true
    @status_change_activity_created_for = saved_changes["status"]
    begin
      create_activity_message!(content)
    ensure
      @creating_status_change_activity = false
    end
  end

  # Chatwoot: ActivityMessageHandler#create_muted_message/#create_unmuted_message
  # -> #create_mute_change_activity. Matches its guard exactly: no
  # Current.user (e.g. a webhook/system context) means no activity
  # message, rather than falling back to "System" the way the
  # assignee/priority activity messages do above.
  def create_muted_message
    return if Current.user_name.blank?

    create_activity_message!("#{Current.user_name} has muted the conversation")
  end

  def create_unmuted_message
    return if Current.user_name.blank?

    create_activity_message!("#{Current.user_name} has unmuted the conversation")
  end

  # Chatwoot: AutoAssignmentHandler#run_auto_assignment — legacy (non-"v2")
  # path only, see AgentAssignmentService's header comment. Runs on every
  # save (create + update), same as Chatwoot's `after_save`; the nested
  # #assign_agent! call this triggers doesn't recurse because
  # #conversation_status_changed_to_open? is false on that inner update
  # (status itself doesn't change).
  def run_auto_assignment
    return unless conversation_status_changed_to_open?
    return unless should_run_auto_assignment?

    allowed_agent_uuids = team_id.present? ? team_member_uuids_with_capacity : inbox.member_uuids_with_assignment_capacity
    AgentAssignmentService.new(conversation: self, allowed_agent_uuids: allowed_agent_uuids).perform
  end

  # Chatwoot: Conversation#conversation_status_changed_to_open?. True both
  # right after creation (new conversations start open) and on an update
  # that actually flips status to open.
  def conversation_status_changed_to_open?
    return false unless open?

    previous_changes.key?(:id) || saved_change_to_status?
  end

  # Chatwoot: AutoAssignmentHandler#should_run_auto_assignment?.
  def should_run_auto_assignment?
    return false unless inbox.enable_auto_assignment?

    assignee_uuid.blank? || inbox.member_uuids.exclude?(assignee_uuid)
  end

  # Chatwoot: AutoAssignmentHandler#team_member_ids_with_capacity.
  def team_member_uuids_with_capacity
    return [] if team.blank? || team.allow_auto_assign.blank?

    inbox.member_uuids_with_assignment_capacity & team.member_uuids
  end
end
