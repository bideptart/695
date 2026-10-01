# Trimmed from Floatchat-web-app's app/models/message.rb. Columns match
# Chatwoot's real `messages` table (plan §1/§3): `account_id` ->
# `company_uuid`, `sender_id` -> `sender_uuid` (a default-api User uuid
# when sender_type is "agent", a contact-api Contact uuid when "contact" —
# plan §3a). `searchkick`/Elasticsearch full-text search and the
# `Liquidable` (message templating) concern from Chatwoot are dropped;
# `source_id` still gives idempotent webhook processing without them.
class Message < ApplicationRecord
  self.table_name = "messages"

  MESSAGE_TYPES = { incoming: 0, outgoing: 1, activity: 2, template: 3 }.freeze
  enum message_type: MESSAGE_TYPES

  attr_accessor :skip_reopen

  # Chatwoot's `status` is an integer-backed enum (sent/delivered/read/
  # failed); this schema's `status` column is already a string (default
  # "sent", plan-scaffold choice made before this Task), so the enum maps
  # symbols to their own name instead of to 0..3 — same four states,
  # stored as readable text rather than an integer.
  STATUSES = { sent: "sent", delivered: "delivered", read: "read", failed: "failed" }.freeze
  enum status: STATUSES

  scope :created_since, ->(datetime) { where("created_at > ?", datetime) }
  # Chatwoot: Message.today — used by the greeting/out-of-office hooks to
  # cap template messages at one per day per conversation.
  scope :today, -> { where("date_trunc('day', created_at) = ?", Date.current) }

  SENDER_TYPES = %w[agent contact agent_bot system].freeze

  # Chatwoot: MessageTemplates::Template::EmailCollect's default copy —
  # see #send_email_collect_message! below.
  EMAIL_COLLECT_MESSAGE = "Please share your email address.".freeze

  belongs_to :inbox
  belongs_to :conversation, touch: :last_activity_at
  # Message-layer depth (Phase 6), task #2 — quoted replies/reply-to
  # threading. A real self-referential FK (see this column's migration
  # header comment for why, over a content_attributes slot). `optional:
  # true` since most messages don't reply to anything;
  # #in_reply_to_same_conversation validates the referenced message
  # belongs to this message's own conversation when set.
  belongs_to :in_reply_to_message, class_name: "Message", foreign_key: :in_reply_to_message_id, optional: true

  NUMBER_OF_PERMITTED_ATTACHMENTS = 15

  # Message-layer depth (Phase 6), task #1 — structured content_attributes
  # shape validation. `content_type` is a free-form string column (no
  # enum) accepting any value with no shape validation before this; only
  # these content_types get their content_attributes shape checked (see
  # ContentAttributesShapeValidator's header comment for why
  # article/voice_call/widget/sticker are skipped) — plain `text`, the
  # overwhelming majority of messages, is untouched.
  SHAPE_VALIDATED_CONTENT_TYPES = %w[input_select cards form input_csat].freeze

  has_many :attachments, dependent: :destroy, autosave: true, before_add: :validate_attachments_limit

  validates :company_uuid, presence: true
  validates :inbox_id, presence: true
  validates :conversation_id, presence: true
  validates :message_type, presence: true
  validates :sender_type, inclusion: { in: SENDER_TYPES }, allow_nil: true
  validate :content_or_attachment_present
  validate :content_attributes_shape, if: -> { SHAPE_VALIDATED_CONTENT_TYPES.include?(content_type) }
  validate :in_reply_to_same_conversation, if: :in_reply_to_message_id?

  # Message-layer depth (Phase 6), task #3 — Liquid templating in
  # outbound content. Only outgoing/template messages (agent replies and
  # the greeting/out-of-office/CSAT/email-collect template sends above)
  # get their content run through Liquid; incoming/activity messages
  # (contact-authored or system-generated) are never processed. Runs
  # before_create rather than before_save so a later #update (e.g. the
  # soft-delete path in Api::Conversations::MessagesController#destroy,
  # which rewrites `content`) never re-processes already-sent content.
  before_create :render_liquid_content!, if: -> { (outgoing? || template?) && content.present? }
  before_save :strip_html_spaces_from_content

  after_create_commit :touch_conversation_reply_time
  after_create_commit :reopen_conversation!, if: :incoming?
  after_create_commit :update_waiting_since
  after_create_commit :process_mentions!, if: :private?
  after_create_commit :send_greeting_message!, if: :incoming?
  after_create_commit :send_out_of_office_message!, if: :incoming?
  after_create_commit :send_email_collect_message!, if: :incoming?
  # Notification subsystem integration -- Chatwoot: MessageFilterHelpers#notifiable? --
  # both directions, never a private note (mentions inside a private note
  # go through #process_mentions! above instead, via
  # EventPublisher.notify_conversation_mention).
  after_create_commit :notify_agents_of_new_message!, if: -> { (incoming? || outgoing?) && !private? }
  # Website-widget-consolidation Phase C -- the generic, channel-agnostic
  # Captain-AI trigger. Deliberately lives at the SAME layer as the three
  # template hooks above (an after_create_commit on Message, gated only
  # by :incoming?) rather than anywhere channel-specific -- this fires
  # for a WhatsApp/Telegram/Email/etc. incoming message exactly the same
  # way it fires for a Website Widget one. See #trigger_captain_ai_reply!
  # below and CaptainAiReplyJob for the actual HTTP call + reply write-back.
  after_create_commit :trigger_captain_ai_reply!, if: :incoming?

  private

  def strip_html_spaces_from_content
    return if content.blank?

    self.content = content.gsub(/&amp;nbsp;?|&nbsp;?|&nsbp;?/i, " ")
  end

  def content_or_attachment_present
    return if content.present? || content_attributes.present? || attachments.any?

    errors.add(:base, "content or content_attributes or attachments must be present")
  end

  # Message-layer depth (Phase 6), task #1 — see
  # ContentAttributesShapeValidator's header comment for the exact shape
  # each content_type enforces and why input_csat is deliberately loose.
  def content_attributes_shape
    ContentAttributesShapeValidator.new(self).validate
  end

  # Message-layer depth (Phase 6), task #2.
  def in_reply_to_same_conversation
    return if in_reply_to_message.nil?

    errors.add(:in_reply_to_message_id, "must reference a message in the same conversation") if in_reply_to_message.conversation_id != conversation_id
  end

  # Message-layer depth (Phase 6), task #3. Wrapped in rescue Liquid::Error
  # inside MessageLiquidRendererService itself (matches Chatwoot's own
  # tolerant behavior) — never raises, never blocks message creation over
  # a bad template; on any Liquid error the original content is kept
  # as-is.
  def render_liquid_content!
    self.content = MessageLiquidRendererService.new(message: self).render
  end

  def validate_attachments_limit(_attachment)
    errors.add(:attachments, message: "exceeded maximum allowed") if attachments.size >= NUMBER_OF_PERMITTED_ATTACHMENTS
  end

  def touch_conversation_reply_time
    conversation.mark_first_reply! if outgoing? && sender_type == "agent"
  end

  # Chatwoot: Message#reopen_conversation. Simplified from
  # #reopen_resolved_conversation — Chatwoot branches there on
  # inbox.active_bot? (agent bots, out of scope) and sets
  # Current.executed_by for activity-message attribution when an API
  # inbox's contact reopens it (inbox-api has no Current.executed_by
  # concept); both branches end the same way here: conversation.open!.
  def reopen_conversation!
    return if skip_reopen
    return if conversation.muted?
    return unless conversation.snoozed? || conversation.resolved?

    # No "Conversation reopened by System" bubble for this one -- see
    # Conversation#skip_status_change_activity's own comment. A manual
    # reopen (agent-driven, via Api::ConversationsController#update_status)
    # never sets this and still shows its own activity message.
    conversation.skip_status_change_activity = true
    conversation.open!
  end

  # See EventPublisher.notify_agents_of_new_message's own comment for why
  # this is a separate call from the plain "socket.emitRoom" broadcast
  # every incoming message already triggers via #touch_conversation_reply_time/
  # the model's own after_commit chain -- that broadcast never persisted
  # anything, so the bell notification panel stayed empty.
  def notify_agents_of_new_message!
    EventPublisher.notify_agents_of_new_message(self)
  end

  # Chatwoot: Message#update_waiting_since / #clear_waiting_since_on_outgoing_response /
  # #set_waiting_since_on_incoming_message (gap-audit §2). Skips the
  # dispatcher_dispatch(REPLY_CREATED, ...) call (no SLA subsystem in this
  # build) and the human_response?/bot_response? branching (no agent bots
  # here) — just the plain contact-waits / agent-replies watermark.
  # update_column rather than Chatwoot's update(...): only waiting_since
  # changes, and none of this model's other after_commit/after_save
  # callbacks (assignment, priority, auto-assignment) key off it, so
  # skipping validations/callbacks here is a safe no-op difference, not a
  # behavioral one.
  def update_waiting_since
    if outgoing? && !private? && conversation.waiting_since.present?
      conversation.update_column(:waiting_since, nil)
    elsif incoming? && conversation.waiting_since.blank?
      conversation.update_column(:waiting_since, created_at)
    end
  end

  # Chatwoot: NotificationListener -> Messages::MentionService (gap-audit
  # §2 — conversation participants + mentions). Only private notes can
  # mention someone.
  def process_mentions!
    MentionService.new(message: self).perform
  end

  # Chatwoot: MessageTemplates::HookExecutionService#should_send_greeting?
  # -> MessageTemplates::Template::Greeting. Caught after the fact — this
  # was missed in the original gap audit/"exact functionality" pass even
  # though `Inbox#greeting_enabled`/`#greeting_message` were already
  # settable via the API; nothing ever sent the greeting. Fires once, on
  # the very first message from a contact on a conversation.
  #
  # Of the other two hooks in Chatwoot's HookExecutionService,
  # out_of_office is now also ported (see #send_out_of_office_message!
  # below, added right after this greeting fix, same follow-up), and
  # email_collect is now also ported, adapted (see
  # #send_email_collect_message! below) — Contact lives in contact-api
  # (plan §3a), not here, so the "contact already has an email" check
  # Chatwoot does first is dropped; see that method's comment for the
  # full adaptation.
  def send_greeting_message!
    return unless conversation.inbox.greeting_enabled? && conversation.inbox.greeting_message.present?
    return unless first_message_from_contact?

    conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: conversation.inbox.greeting_message
    )
  end

  # Chatwoot: MessageTemplates::HookExecutionService#first_message_from_contact?
  def first_message_from_contact?
    conversation.messages.outgoing.count.zero? && conversation.messages.template.count.zero?
  end

  # Chatwoot: MessageTemplates::HookExecutionService#should_send_out_of_office_message?
  # -> MessageTemplates::Template::OutOfOffice. The gap flagged alongside
  # the greeting-message fix, now built. Skips the campaign-conversation
  # and tweet checks Chatwoot does first (neither concept exists in this
  # build — no campaigns, no Twitter channel), so this starts from the
  # incoming? check straight through to the four real conditions:
  # - no agent has sent a non-private outgoing message in the last 5
  #   minutes (an active human conversation suppresses the auto-reply)
  # - the inbox is currently out_of_office?
  # - no template message has already gone out today on this
  #   conversation (shared cooldown with the greeting message, via the
  #   same `messages.today.template` check Chatwoot uses)
  # - out_of_office_message is actually set
  def send_out_of_office_message!
    return if recent_agent_reply?
    return unless conversation.inbox.out_of_office?
    return unless conversation.messages.today.template.empty?
    return if conversation.inbox.out_of_office_message.blank?

    conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: conversation.inbox.out_of_office_message
    )
  end

  def recent_agent_reply?
    conversation.messages.outgoing.where(private: false).where("messages.created_at > ?", 5.minutes.ago).exists?
  end

  # Chatwoot: MessageTemplates::HookExecutionService#should_send_email_collect_message?
  # -> MessageTemplates::Template::EmailCollect. This was the one hook
  # README.md flagged as "genuinely unported" after the greeting/
  # out-of-office follow-up: Chatwoot's real check is
  # `contact.email.blank?` before asking for an email address, and this
  # service has no local Contact model to check against — Contact is
  # owned by contact-api (plan §3a), not here (see ContactInbox's header
  # comment: contact_uuid/source_id/pubsub_token/hmac_verified is all
  # inbox-api knows about a contact).
  #
  # Adapted rather than dropped: this fires once per conversation
  # (guarded by "no input_email message sent yet" below, not a daily
  # Message.today cooldown — the greeting/out-of-office hooks' cooldown
  # exists because those can plausibly fire again on a later day of the
  # same conversation; asking for an email is genuinely once-ever per
  # conversation) for Web Widget inboxes with `enable_email_collect` on
  # (new column, see its migration's header comment — added specifically
  # to give an inbox owner a way to suppress this now that inbox-api
  # can't tell whether the contact already gave an email). The dropped
  # "contact has no email yet" check means this WILL ask a contact who
  # already provided their email on a previous conversation to provide it
  # again — a real, accepted behavioral difference from Chatwoot, not an
  # oversight. If/when contact-api exposes a way to check a contact's
  # email (an admin API call, matching how this build already treats
  # contact_uuid/assignee_uuid as opaque foreign identifiers per plan
  # §3a), this method should call out to it and restore the original
  # blank-email guard.
  def send_email_collect_message!
    return unless conversation.inbox.web_widget?
    return unless conversation.inbox.enable_email_collect?
    # An optional pre-chat email field may be left blank. Suppress the
    # collection prompt only when that enabled field actually supplied an
    # email on an incoming message; otherwise keep asking via input_email.
    return if prechat_email_provided?
    return if conversation.messages.where(content_type: "input_email").exists?

    msg = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content_type: "input_email",
      content: EMAIL_COLLECT_MESSAGE,
    )
    EventPublisher.message_created(msg)
    WebhookDeliveryService.deliver("message_created", msg.as_json, company_uuid: msg.company_uuid, inbox_id: msg.inbox_id)
  end

  # Website-widget-consolidation Phase C -- "does this inbox have a
  # Captain assistant attached" (Inbox#captain_ai_enabled?, Phase B) is
  # the ONLY condition, checked generically for every channel -- there is
  # no `if channel == WebWidget` anywhere in this path, by explicit
  # requirement. `conversation.assignee_uuid.present?` mirrors the exact
  # same "human has taken over" semantics #web_widget_poll's
  # `human_taken_over` already exposes to the (old) widget/captain-api
  # bridge -- once a human agent is assigned, the AI stops auto-replying
  # on that thread, same rule, same field, not a second state model.
  # Backgrounded (CaptainAiReplyJob) rather than called inline here for
  # the same reason every other outbound network call in this app is a
  # job, not an inline `after_create_commit` side effect: the AI call is
  # a real HTTP round trip to captain-api (which itself calls OpenAI),
  # far too slow to block the message-create response any inbound
  # channel is waiting on.
  def trigger_captain_ai_reply!
    return unless conversation.inbox.captain_ai_enabled?
    # assignee_uuid: a human agent already owns this thread (same field
    # #web_widget_poll's human_taken_over already reads). pending: this
    # job's own "handoff" write-back (CaptainAiReplyJob) -- Chatwoot's
    # existing, otherwise-unused-in-this-app STATUSES[:pending], reused
    # as "needs a human, stop auto-replying" rather than a new column.
    return if conversation.assignee_uuid.present? || conversation.pending?

    CaptainAiReplyJob.perform_later(id)
  end

  private

  # Returns true only when ALL conditions are met:
  # 1. The inbox has the pre-chat form turned on.
  # 2. The email field (key: "emailAddress") is explicitly enabled
  #    inside pre_chat_form_options.fields.
  # 3. The visitor supplied a non-blank collected_email value.
  #
  # Used by #send_email_collect_message! to avoid asking for email twice,
  # without treating an optional, blank pre-chat email input as an answer.
  def prechat_email_provided?
    channel = conversation.inbox.channel
    return false unless channel.respond_to?(:pre_chat_form_enabled?) && channel.pre_chat_form_enabled?

    fields = channel.pre_chat_form_options&.dig("fields") || []
    return false unless fields.any? { |f| f["key"] == "emailAddress" && f["enabled"] }

    conversation.messages.incoming.where(
      "NULLIF(BTRIM(additional_attributes ->> 'collected_email'), '') IS NOT NULL"
    ).exists?
  end
end
