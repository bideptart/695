class Api::ConversationsController < Api::BaseController
  before_action :set_conversation, only: %i[show destroy update_status toggle_priority update_sla_policy add_label remove_label update_last_seen unread mute unmute custom_attributes toggle_typing_status]

  DEFAULT_PAGE_SIZE = 25
  CONVERSATION_JSON_OPTS = { include: { labels: { only: %i[id title color] } }, methods: %i[unread_count contact_display_name last_message_summary csat_rating csat_feedback] }.freeze

  # Chatwoot: ConversationFinder (frontend "conversation list" query),
  # ported onto this pre-existing index action rather than a new endpoint
  # — filter/page/per_page keep working exactly as before, everything
  # below is additive. `#filter` (the separate ad-hoc condition-list DSL,
  # ConversationFilterService) is untouched.
  def index
    scope = base_index_scope

    # meta counts are computed off `scope` — every other active filter
    # (inbox_id/team_id/status/mentioned/q/conversation_type) applies to
    # them, but never the assignee-related filters below, since those are
    # exactly the dimension being counted (Chatwoot's ConversationFinder
    # computes its own mine/unassigned/all counts the same way: from the
    # same base query the list itself is built from, before the
    # assignee-type tab filter narrows it further). This is inherently a
    # little fuzzy where Chatwoot's own semantics get fuzzy too (e.g.
    # whether an unrelated assignee_uuid=... filter should also exclude
    # itself from its own counts) — judgment call, not a exact 1:1 port.
    meta = {
      mine_count: scope.where(assignee_uuid: Current.user_uuid).count,
      unassigned_count: scope.where(assignee_uuid: nil).count,
      assigned_count: scope.where.not(assignee_uuid: nil).count,
      all_count: scope.count,
    }

    conversations = apply_assignee_filters(scope)

    page = [params[:page].to_i, 1].max
    per_page = DEFAULT_PAGE_SIZE
    conversations = conversations.includes(:contact_inbox, :inbox).order(index_sort_order).limit(per_page).offset((page - 1) * per_page)

    render_success conversations.as_json(CONVERSATION_JSON_OPTS), meta: meta.merge(page: page, per_page: per_page)
  end

  def show
    render_success @conversation.as_json(CONVERSATION_JSON_OPTS)
  end

  # Chat secondary sidebar's conversation-list search box, "Messages"
  # group (frontend request: show which individual message matched, not
  # only which conversation contains one). #index's own `q` param
  # (apply_free_text_search) already narrows the conversation LIST to
  # ones with a match, but returns conversation rows, never the matching
  # message itself/its content/where it falls in the thread -- there was
  # no way to show "Bot wrote: ..." style result rows at all without this.
  # Same ILIKE + trigram index (idx_messages_content_trgm) as that
  # existing search, just returning Message rows with just enough
  # conversation context to link back (id, display_id, inbox name) rather
  # than the full conversation payload #index already covers.
  MESSAGE_SEARCH_LIMIT = 20

  def search_messages
    q = params[:q].to_s.strip
    return render_success([]) if q.blank?

    like_value = "%#{Conversation.sanitize_sql_like(q)}%"
    messages = Message
      .where(company_uuid: Current.company_uuid)
      .where("content ILIKE ?", like_value)
      .includes(conversation: :inbox)
      .order(created_at: :desc)
      .limit(MESSAGE_SEARCH_LIMIT)

    render_success(messages.map { |m| serialize_search_message(m) })
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#create (agent/
  # API-initiated conversation, as opposed to the contact-initiated path
  # every Api::WebhooksController inbound handler already covers).
  #
  # Body:
  #   inbox_id: 1,                    # required
  #   contact_inbox_id: 7,            # OR contact_uuid (+ optional
  #   contact_uuid: "...",            # source_id, defaults to
  #   source_id: "...",               # contact_uuid) — find-or-create,
  #                                    # same pattern as
  #                                    # Api::WebhooksController#find_or_create_conversation!
  #   assignee_uuid: "...",           # optional
  #   team_id: 5,                     # optional
  #   additional_attributes: {...},   # optional
  #   custom_attributes: {...},       # optional
  #
  # No initial-message param on purpose: an outgoing message on a
  # freshly-created conversation goes through
  # Api::Conversations::MessagesController#create the same way every
  # other outgoing message does (attachments, deliver_to_channel!, the
  # WhatsApp messaging-window check, etc.) — reimplementing that path
  # inline here would either duplicate it or silently skip it, so the
  # client makes a second POST .../messages call instead. See the task
  # brief this was built from for the same reasoning.
  def create
    inbox = Inbox.where(company_scope).find(create_params[:inbox_id])
    contact_inbox = resolve_contact_inbox!(inbox)
    team = create_params[:team_id].present? ? Team.where(company_scope).find(create_params[:team_id]) : nil

    conversation = Conversation.create!(
      company_uuid: Current.company_uuid,
      inbox_id: inbox.id,
      contact_inbox_id: contact_inbox&.id,
      contact_uuid: contact_inbox&.contact_uuid,
      assignee_uuid: create_params[:assignee_uuid],
      team_id: team&.id,
      sla_policy_id: create_params[:sla_policy_id],
      additional_attributes: create_params[:additional_attributes] || {},
      custom_attributes: create_params[:custom_attributes] || {},
    )
    EventPublisher.conversation_created(conversation)
    # Phase 7, task #6 — outbound webhook fan-out (see
    # WebhookDeliveryService's header comment).
    WebhookDeliveryService.deliver("conversation_created", conversation.as_json, company_uuid: conversation.company_uuid, inbox_id: conversation.inbox_id)
    render_success conversation.as_json(CONVERSATION_JSON_OPTS), status: :created
  end

  def destroy
    unless Current.role == "ADMIN"
      return render json: { success: false, error: { message: "Only admins can delete conversations" } }, status: :forbidden
    end

    @conversation.destroy
    head :no_content
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#filter ->
  # Conversations::FilterService (gap-audit 1.4). Executes an ad-hoc
  # filter payload — the same shape a saved CustomFilter#query holds, so
  # the frontend can POST either a fresh filter or a saved one's payload
  # here. See ConversationFilterService for what's ported vs. trimmed.
  def filter
    result = ConversationFilterService.new(
      payload: params[:payload],
      company_uuid: Current.company_uuid,
      user_uuid: Current.user_uuid,
      page: params[:page]
    ).perform
    render_success result[:conversations].as_json(CONVERSATION_JSON_OPTS), meta: result[:count]
  rescue ConversationFilterService::InvalidFilter => e
    render json: { success: false, error: { message: e.message } }, status: :unprocessable_entity
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#toggle_status.
  # An explicit :status flips/sets status directly (and can carry
  # :snoozed_until alongside status: "snoozed", gap-audit 1.5); omitting
  # it falls back to Conversation#toggle_status's open<->resolved toggle.
  def update_status
    if params[:status].present?
      @conversation.status = params[:status]
      @conversation.snoozed_until = parse_date_time(params[:snoozed_until]) if params[:snoozed_until].present?
      @conversation.save!
    else
      @conversation.toggle_status
    end
    EventPublisher.conversation_status_changed(@conversation)
    # Phase 7, task #6 — outbound webhook fan-out (see
    # WebhookDeliveryService's header comment).
    WebhookDeliveryService.deliver(
      "conversation_status_changed",
      { id: @conversation.id, uuid: @conversation.uuid, status: @conversation.status },
      company_uuid: @conversation.company_uuid, inbox_id: @conversation.inbox_id
    )
    self_assign_on_open! if should_self_assign_on_open?
    render_success @conversation.as_json(CONVERSATION_JSON_OPTS)
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#toggle_priority
  # (gap-audit 1.5). params[:priority] blank/absent clears the priority.
  def toggle_priority
    @conversation.toggle_priority(params[:priority])
    render_success @conversation.as_json(CONVERSATION_JSON_OPTS)
  end

  # New endpoint (SLA follow-up task), mirroring #toggle_priority's shape
  # exactly: params[:sla_policy_id] blank/absent clears it, matching
  # Chatwoot's own "sla_policy_id: nil unassigns" semantics. This is the
  # only way to (re)assign a conversation's SLA policy after creation --
  # there's no generic conversation PATCH/update endpoint in this
  # controller to fold it into (see the routes.rb comment on this
  # action). The actual session-creation/finalization and activity
  # message are handled by Conversation's own after_commit hooks
  # (#handle_sla_policy_assignment/#create_sla_policy_change_activity),
  # not here -- same "controller just changes the attribute, model reacts"
  # split as every other conversation field this controller touches.
  def update_sla_policy
    @conversation.update!(sla_policy_id: params[:sla_policy_id].presence)
    render_success @conversation.as_json(CONVERSATION_JSON_OPTS)
  end

  def add_label
    label = Label.where(company_scope).find(params[:label_id])
    ConversationLabel.find_or_create_by!(conversation: @conversation, label: label)
    render_success @conversation.reload.as_json(CONVERSATION_JSON_OPTS)
  end

  def remove_label
    ConversationLabel.where(conversation: @conversation, label_id: params[:label_id]).destroy_all
    render_success @conversation.reload.as_json(CONVERSATION_JSON_OPTS)
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#update_last_seen
  # (gap-audit 1.3). Throttled the same way: an immediate write whenever
  # there's something genuinely unread to catch up on, otherwise at most
  # once/hour per watermark to limit DB churn from agents flipping between
  # conversations. update_columns bypasses validations/callbacks on
  # purpose — this is bookkeeping, not a real attribute change (no
  # auto-assignment or activity message should fire from it).
  def update_last_seen
    if self_assignee? && @conversation.assignee_unread_messages.any?
      update_last_seen_on_conversation(Time.current, true)
    elsif !self_assignee? && @conversation.unread_messages.any?
      update_last_seen_on_conversation(Time.current, false)
    elsif should_update_last_seen?
      update_last_seen_on_conversation(Time.current, self_assignee?)
    end
    render_success(nil)
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#unread — "mark as
  # unread": rewinds the watermark to just before the last incoming
  # message (or clears it entirely if there's never been one), which
  # makes that message (and anything after it) show as unread again.
  def unread
    last_incoming_message = @conversation.messages.incoming.last
    last_seen_at = last_incoming_message.present? ? last_incoming_message.created_at - 1.second : nil
    update_last_seen_on_conversation(last_seen_at, true)
    render_success @conversation.reload.as_json(CONVERSATION_JSON_OPTS)
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#mute/#unmute
  # (gap-audit §2 — adapted, see Conversation#mute!'s comment).
  def mute
    @conversation.mute!
    render_success(nil)
  end

  def unmute
    @conversation.unmute!
    render_success(nil)
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#custom_attributes
  # (gap-audit §2). Replaces the whole custom_attributes hash, same as the
  # source — not a merge.
  def custom_attributes
    @conversation.custom_attributes = params.permit(custom_attributes: {})[:custom_attributes]
    @conversation.save!
    render_success @conversation.as_json(CONVERSATION_JSON_OPTS)
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#toggle_typing_status
  # / Conversations::TypingStatusManager#toggle_typing_status. params[:typing_status]
  # is "on" or "off" (anything else is treated as "off"); broadcasts the
  # acting agent's typing state to the rest of the company over the
  # existing NATS -> socket-api pipeline -- see EventPublisher#conversation_typing's
  # own comment for why that's the "get-typing" socket event rather than
  # ActionCable. Fire-and-forget, same as every other EventPublisher call
  # in this controller -- no DB write here at all, so there's nothing to
  # roll back if the publish itself no-ops (e.g. NATS down).
  def toggle_typing_status
    EventPublisher.conversation_typing(@conversation, Current.user_uuid, params[:typing_status] == "on")
    render_success(nil)
  end

  private

  # Every non-assignee index filter — inbox_id/team_id/status/mentioned/
  # q/conversation_type — lives here so the meta counts (assignee-blind)
  # and the actual list (assignee filters applied on top, see
  # #apply_assignee_filters) both build off the exact same base query.
  def base_index_scope
    scope = Conversation.where(company_scope)
    scope = scope.where(inbox_id: params[:inbox_id]) if params[:inbox_id].present?
    scope = scope.where(team_id: params[:team_id]) if params[:team_id].present?
    scope = scope.where(status: Conversation.statuses[params[:status]]) if params[:status].present?
    # Chatwoot: ConversationFinder's conversation_type: "mention" branch
    # (gap-audit §2 — conversation participants + mentions), reachable
    # here as ?mentioned=true rather than a separate endpoint, since
    # Chatwoot doesn't have one either — mentions are just another
    # conversation-list filter.
    if ActiveModel::Type::Boolean.new.cast(params[:mentioned])
      scope = scope.where(id: Mention.where(company_uuid: Current.company_uuid, user_uuid: Current.user_uuid).select(:conversation_id))
    end
    scope = apply_free_text_search(scope) if params[:q].present?
    scope = apply_conversation_type(scope) if params[:conversation_type].present?
    scope = apply_label_filter(scope) if params[:label_id].present?
    scope
  end

  # Chatwoot: ConversationFinder's `labels:` branch (Chat secondary
  # sidebar's LABELS section, user request 2026-09-16 -- "all other in
  # secondary bar behaves like filters"). Conversation#labels is a real
  # `has_many :labels, through: :conversation_labels` association
  # already (see #add_label/#remove_label above) -- this was simply
  # never plumbed into the list query at all, so clicking a label in the
  # sidebar highlighted the row but had zero effect on which
  # conversations showed. A subquery against conversation_labels, same
  # style as #apply_free_text_search's Message subquery above, rather
  # than `scope.joins(:labels)` -- a join would need an explicit
  # `.distinct` to avoid row duplication if a conversation ever carried
  # the label twice; the subquery can't duplicate rows by construction.
  def apply_label_filter(scope)
    scope.where(id: ConversationLabel.where(label_id: params[:label_id]).select(:conversation_id))
  end

  # Chatwoot: ConversationFinder's basic query-based search (`q:`) —
  # ILIKE against messages.content, matched against the GIN trigram index
  # already on that column (idx_messages_content_trgm, db/schema.rb) so
  # this stays index-backed rather than a sequential scan.
  #
  # Also matches the conversation's own NAME (contact_inboxes.display_name
  # — what Conversation#contact_display_name renders from, and what the
  # agent sees as the row title), not just message bodies. Searching a
  # contact's name used to return nothing at all unless that name also
  # happened to appear inside one of their messages, which is not how the
  # search box reads to an agent: they expect "both the messages and the
  # conversation name". The two are OR'd via separate id subqueries rather
  # than a join, same no-row-duplication reasoning #apply_label_filter's
  # own comment gives.
  def apply_free_text_search(scope)
    like_value = "%#{Conversation.sanitize_sql_like(params[:q].to_s)}%"
    message_matches = Message.where(company_uuid: Current.company_uuid).where("content ILIKE ?", like_value).select(:conversation_id)
    name_matches = Conversation.where(company_uuid: Current.company_uuid)
      .joins(:contact_inbox)
      .where("contact_inboxes.display_name ILIKE ?", like_value)
      .select(:id)
    scope.where(id: message_matches).or(scope.where(id: name_matches))
  end

  # #search_messages' own row shape -- deliberately flat/minimal (not
  # CONVERSATION_JSON_OPTS) since the frontend only needs enough to render
  # a result row and jump to the conversation, not the full conversation
  # payload #index already covers for the same search term.
  def serialize_search_message(message)
    conversation = message.conversation
    {
      id: message.id,
      conversation_id: message.conversation_id,
      conversation_display_id: conversation&.display_id,
      inbox_name: conversation&.inbox&.name,
      sender_type: message.sender_type,
      content: message.content,
      created_at: message.created_at,
    }
  end

  # Chatwoot: ConversationFinder's conversation_type "unattended"/
  # "participating" branches.
  #   - "unattended": this schema has no dedicated "first response" flag,
  #     so "hasn't been attended to yet" is proxied, as the task brief
  #     calls out, by "the conversation's most recent message is still
  #     incoming (from the contact)" — checked via a correlated scalar
  #     subquery for the truly most-recent message's message_type
  #     (ORDER BY created_at DESC LIMIT 1), not merely "no non-incoming
  #     message ever exists" — a conversation can have an earlier
  #     automated outgoing message (e.g. the greeting/out-of-office
  #     templates, Message#send_greeting_message!) and still be
  #     unattended if a later incoming message is what's actually last.
  #   - "participating": conversations where the caller is a
  #     ConversationParticipant (gap-audit §2's participants/mentions
  #     feature), same table #index's own ?mentioned=true filter already
  #     queries above.
  def apply_conversation_type(scope)
    case params[:conversation_type]
    when "unattended"
      scope.where(
        "(SELECT m.message_type FROM messages m WHERE m.conversation_id = conversations.id " \
        "ORDER BY m.created_at DESC LIMIT 1) = ?",
        Message.message_types[:incoming]
      )
    when "participating"
      scope.where(id: ConversationParticipant.where(company_uuid: Current.company_uuid, user_uuid: Current.user_uuid).select(:conversation_id))
    else
      scope
    end
  end

  # assignee_uuid is the existing raw-uuid filter; assignee_type is
  # Chatwoot's ConversationFinder tab vocabulary (me/unassigned/assigned)
  # — both can be given together (assignee_type narrows further), though
  # in practice a caller picks one or the other.
  def apply_assignee_filters(scope)
    scope = scope.where(assignee_uuid: params[:assignee_uuid]) if params[:assignee_uuid].present?
    case params[:assignee_type]
    when "me" then scope.where(assignee_uuid: Current.user_uuid)
    when "unassigned" then scope.where(assignee_uuid: nil)
    when "assigned" then scope.where.not(assignee_uuid: nil)
    else scope
    end
  end

  # Chatwoot: ConversationFinder's sort_by (`SORT_ORDERS`) — trimmed to
  # the columns the brief calls for. priority has no numeric column here
  # (plan-scaffold string enum, see Conversation), so it orders through
  # an explicit CASE ranking, treating NULL the same as "no priority"
  # (lowest) — equivalent to NULLS LAST for a DESC sort. waiting_since is
  # a real nullable timestamp (NULL once resolved, see
  # Conversation#clear_waiting_since_on_resolve), sorted ascending
  # (longest-waiting first) with an explicit NULLS LAST so resolved
  # conversations sort to the end instead of the front.
  def index_sort_order
    case params[:sort_by]
    when "created_at"
      { created_at: :desc }
    when "priority"
      Arel.sql("CASE priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END DESC, last_activity_at DESC")
    when "waiting_since"
      Arel.sql("waiting_since ASC NULLS LAST")
    else
      { last_activity_at: :desc }
    end
  end

  # Chatwoot: Api::V1::Accounts::ConversationsController#should_assign_conversation?/
  # #assign_conversation, called from the same toggle_status action this
  # inbox-api update_status mirrors. Reopening an unassigned conversation
  # self-assigns it to the acting agent; agent bots and non-agent callers
  # (contacts, webhooks) never trigger this. "agent" is whatever role
  # string default-api's /v2/verify-token sends for a human agent user
  # (plan §3a) — inbox-api treats Current.role as an opaque passthrough
  # everywhere else too.
  # Matches Chatwoot exactly: no blank-assignee guard — every manual
  # transition to "open" by an agent reassigns to that agent, even if
  # someone else already held it.
  def should_self_assign_on_open?
    @conversation.open? && Current.role == "agent"
  end

  def self_assign_on_open!
    @conversation.assign_agent!(Current.user_uuid, target_name: Current.user_name)
  end

  # Chatwoot: #assignee? — same check as Conversation#self_assigned?
  # (assignee_uuid present and equal to the acting user), reused here
  # rather than duplicated.
  def self_assignee?
    @conversation.self_assigned?
  end

  def update_last_seen_on_conversation(last_seen_at, update_assignee)
    updates = { agent_last_seen_at: last_seen_at }
    updates[:assignee_last_seen_at] = last_seen_at if update_assignee
    @conversation.update_columns(updates)
  end

  def should_update_last_seen?
    agent_needs_update = @conversation.agent_last_seen_at.blank? || @conversation.agent_last_seen_at < 1.hour.ago
    return agent_needs_update unless self_assignee?

    assignee_needs_update = @conversation.assignee_last_seen_at.blank? || @conversation.assignee_last_seen_at < 1.hour.ago
    agent_needs_update || assignee_needs_update
  end

  # Chatwoot: DateRangeHelper#parse_date_time, trimmed to what
  # snoozed_until needs. Bad/blank input is treated as "no snooze time"
  # rather than a 422, matching the source controller's tolerant parsing.
  def parse_date_time(value)
    Time.zone.parse(value.to_s)
  rescue ArgumentError, TypeError
    nil
  end

  def create_params
    params.permit(:inbox_id, :contact_inbox_id, :contact_uuid, :source_id, :assignee_uuid, :team_id,
                   :sla_policy_id,
                   additional_attributes: {}, custom_attributes: {})
  end

  # Mirrors Api::WebhooksController#find_or_create_conversation!'s own
  # ContactInbox lookup (find_or_create_by! on inbox_id+source_id) rather
  # than inventing a second pattern for the same model. Given an explicit
  # contact_inbox_id, it's scoped to this inbox only — same company-
  # isolation guarantee as everything else in this controller, since the
  # inbox itself is already company-scoped above.
  def resolve_contact_inbox!(inbox)
    return ContactInbox.where(inbox_id: inbox.id).find(create_params[:contact_inbox_id]) if create_params[:contact_inbox_id].present?
    return nil if create_params[:contact_uuid].blank?

    source_id = create_params[:source_id].presence || create_params[:contact_uuid]
    ContactInbox.find_or_create_by!(inbox: inbox, source_id: source_id) do |ci|
      ci.contact_uuid = create_params[:contact_uuid]
    end
  end

  def set_conversation
    @conversation = Conversation.where(company_scope).find(params[:id])
  end
end
