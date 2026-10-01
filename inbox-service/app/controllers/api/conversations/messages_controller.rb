class Api::Conversations::MessagesController < Api::BaseController
  before_action :set_conversation
  before_action :set_message, only: %i[update destroy retry translate]
  before_action :ensure_api_inbox, only: :update

  DELETED_CONTENT = "This message was deleted".freeze
  # Phase 4 (media-messages-handling-plan.md) — filename/file_size added
  # alongside file_url so the frontend can render a real document/PDF
  # card (name + size), not just a bare download link. See Attachment#filename/#file_size.
  MESSAGE_JSON_OPTS = { include: { attachments: { methods: %i[file_url filename file_size] } } }.freeze

  # Message-layer depth (Phase 6), task #4 — message-level free-text
  # search. Conversation-level search (`GET /api/conversations?q=...`)
  # already existed (Api::ConversationsController#index, ported in an
  # earlier phase); this is the message-level equivalent, scoped to one
  # conversation's own messages rather than returning matching
  # conversations. Same ILIKE-against-content approach, backed by the
  # same `idx_messages_content_trgm` GIN trigram index (db/schema.rb).
  def index
    scope = @conversation.messages.order(:created_at)
    scope = apply_free_text_search(scope) if params[:q].present?

    render_success scope.as_json(MESSAGE_JSON_OPTS)
  end

  # Outgoing (agent reply) — see plan §4. Inbound messages come through
  # Api::WebhooksController instead, not this action.
  def create
    merged_params = message_params.merge(
      company_uuid: Current.company_uuid,
      inbox_id: @conversation.inbox_id,
      sender_type: "agent",
      sender_uuid: Current.user_uuid,
      message_type: :outgoing,
    )
    
    merged_params[:content_attributes] = (merged_params[:content_attributes] || {}).merge(
      "sender_name" => Current.user_name,
      "sender_avatar" => Current.user_profile
    ).compact

    message = @conversation.messages.build(merged_params)
    attach_files!(message)
    message.save!
    EventPublisher.message_created(message)
    # Phase 7, task #6 — outbound webhook fan-out (see
    # WebhookDeliveryService's header comment).
    WebhookDeliveryService.deliver("message_created", message.as_json, company_uuid: message.company_uuid, inbox_id: message.inbox_id)
    deliver_to_channel!(message)
    render_success message.as_json(MESSAGE_JSON_OPTS), status: :created
  end

  # Chatwoot: Api::V1::Accounts::Conversations::MessagesController#update
  # (gap-audit §2 — message status/retry/soft-delete). Restricted to API-
  # channel inboxes, same as the source: WhatsApp/Facebook/Instagram get
  # their delivery status from the provider's own webhook receipts
  # (gap-audit §2's "provider delivery receipts" item, tracked separately
  # as Task #31), not a manual status PATCH.
  def update
    if params[:content_attributes].present?
      new_attrs = params.permit(content_attributes: {})[:content_attributes] || {}
      @message.update!(content_attributes: @message.content_attributes.merge(new_attrs))

      if new_attrs[:submitted_email].present? && @conversation.contact_uuid.present?
        begin
          email_local_part = new_attrs[:submitted_email].to_s.split("@").first.to_s
          derived_name = email_local_part.gsub(/[0-9_.\-]/, " ").strip.split.map(&:capitalize).join(" ")
          derived_name = email_local_part.split(".").first.capitalize if derived_name.blank?
          derived_name = "User" if derived_name.blank?

          ContactApiService.send(:internal_post, "/api/internal/contact/upsert") do |req|
            req.body = ContactApiService.send(:auth_body_fields,
              company_uuid: Current.company_uuid,
              db_name: Current.db_name
            ).merge(
              contact_uuid: @conversation.contact_uuid,
              name: {
                first: derived_name,
                last: ""
              },
              contact: {
                email: new_attrs[:submitted_email]
              }
            )
          end

          # Update the ContactInbox display_name so the agent panel shows the real name immediately
          contact_inbox = ContactInbox.find_by(
            inbox_id: @conversation.inbox_id,
            contact_uuid: @conversation.contact_uuid
          )
          contact_inbox&.update_columns(display_name: derived_name)

          EventPublisher.publish_omni_channel_event(@conversation, "conversation.updated") if defined?(EventPublisher)
        rescue StandardError => e
          Rails.logger.error("Failed to update contact email for conversation #{@conversation.id}: #{e.message}")
        end
      end
    end
    MessageStatusUpdateService.new(@message, status_params[:status], status_params[:external_error]).perform if status_params[:status].present?
    
    # Broadcast the updated message so clients (Agent Dashboard, Widget) update instantly
    EventPublisher.message_updated(@message)
    
    render_success @message.reload.as_json
  end

  # Chatwoot: #destroy — a soft delete. The row stays (attachments and any
  # webhook-delivery history referencing it by id survive); content is
  # overwritten and content_attributes[:deleted] flags it for the
  # frontend to render as "This message was deleted".
  def destroy
    ActiveRecord::Base.transaction do
      @message.update!(content: DELETED_CONTENT, content_type: "text", content_attributes: { deleted: true })
      @message.attachments.destroy_all
    end
    render_success @message.reload.as_json
  end

  # Chatwoot: #retry — resets a failed outgoing message back to "sent"
  # and re-attempts outbound delivery. Re-attempted via the same
  # deliver_to_channel! path #create uses, which now enqueues
  # MessageDeliveryJob instead of sending inline (see that method's own
  # comment).
  def retry
    MessageStatusUpdateService.new(@message, "sent").perform
    @message.update!(content_attributes: {})
    deliver_to_channel!(@message)
    render_success @message.reload.as_json
  end

  # Message-layer depth (Phase 6), task #6 —
  # POST .../messages/:id/translate (body: target_language). Caches the
  # result in content_attributes['translations'][target_language] (same
  # jsonb-nesting-under-a-namespaced-key convention the content-type/CSAT
  # work already established for this column) so a repeat request for
  # the same language returns the cached value without a second API
  # call. See GoogleTranslateService's header comment for the untested/
  # placeholder-API-key caveat — this endpoint surfaces a real 502 rather
  # than a silent fallback when the call fails, since there's no sane
  # "translation unavailable" content to substitute.
  def translate
    target_language = params.require(:target_language)
    cached = @message.content_attributes.dig("translations", target_language)
    translated = cached || MessageTranslationService.new.translate(text: @message.content, target_language: target_language)
    cache_translation!(target_language, translated) if cached.blank?

    render_success @message.as_json.merge(translated_content: translated, target_language: target_language)
  rescue MessageTranslationService::TranslationError => e
    Rails.logger.warn("[translate] message=#{@message.id} lang=#{target_language}: #{e.message}")
    render json: { success: false, error: { message: e.message } }, status: :bad_gateway
  end

  private

  # Phase 2 channels (Whatsapp/FacebookPage/Instagram/Telegram, plan §8)
  # implement `#deliver_message!` on their Channel model; Phase 1 channels
  # don't (Web Widget/Email/API are pulled by the client, not pushed to a
  # provider), so this is a no-op for them.
  #
  # Sidekiq wiring (background jobs) — the actual provider call
  # (`channel.deliver_message!`) now happens in MessageDeliveryJob
  # (queue: `deliveries`, with retries on a transient network failure —
  # see that job's header comment) instead of inline here. Everything
  # ABOVE the enqueue call stays synchronous on purpose: both are cheap,
  # no-external-I/O checks, and a window-closed message needs its
  # "failed" status set immediately rather than after a queue round-trip
  # (an agent hitting "retry" a few seconds later shouldn't have to wait
  # for a job to even start before finding out it'll fail the same way
  # again).
  #
  # Phase 7, task #2 — real bug found while extracting
  # BaseChannelSendService: this was called unconditionally per
  # message, with no check for a private/internal note. An agent's
  # private note (message_type is hardcoded to :outgoing above
  # regardless of the `private` flag on the same #create request) was
  # getting pushed straight out to whatever provider this inbox's
  # channel talks to. Fixed here rather than only in
  # BaseChannelSendService#deliverable? so the fix covers every
  # channel, including EmailSmtpService (not refactored onto that
  # base — see its header comment).
  def deliver_to_channel!(message)
    return if message.private?

    channel = @conversation.inbox.channel
    return unless channel.respond_to?(:deliver_message!)

    unless MessageWindowService.new(conversation: @conversation).can_reply?
      MessageStatusUpdateService.new(message, "failed", "outside the 24-hour messaging window").perform
      return
    end

    MessageDeliveryJob.perform_later(channel, message)
  rescue StandardError => e
    # Guards the *enqueue* call now (e.g. Redis/Sidekiq unreachable),
    # not the provider send itself — that's MessageDeliveryJob's job.
    # Same fire-and-forget reasoning as before: a queueing outage
    # shouldn't fail the agent's API request either.
    Rails.logger.error("inbox-api: failed to enqueue outbound delivery for message #{message.id}: #{e.message}")
  end

  # `params[:attachments]` — an array of uploaded files
  # (`multipart/form-data`), same shape as Chatwoot's own
  # `Messages::MessageBuilder#process_attachments`.
  def attach_files!(message)
    Array(params[:attachments]).each do |uploaded|
      message.attachments.build(company_uuid: Current.company_uuid, file: uploaded, file_type: FileTypeHelper.infer(uploaded.content_type))
    end
  end

  def set_conversation
    @conversation = Conversation.where(company_uuid: Current.company_uuid).find(params[:conversation_id])
  end

  def set_message
    @message = @conversation.messages.find(params[:id])
  end

  # Message-layer depth (Phase 6), task #4.
  def apply_free_text_search(scope)
    like_value = "%#{Message.sanitize_sql_like(params[:q].to_s)}%"
    scope.where("content ILIKE ?", like_value)
  end

  # Message-layer depth (Phase 6), task #6.
  def cache_translation!(target_language, translated)
    attrs = @message.content_attributes.deep_dup
    attrs["translations"] ||= {}
    attrs["translations"][target_language] = translated
    @message.update!(content_attributes: attrs)
  end

  def ensure_api_inbox
    return if @conversation.inbox.api?

    render json: { success: false, error: { message: "Message status update is only allowed for API inboxes" } }, status: :forbidden
  end

  def status_params
    params.permit(:status, :external_error)
  end

  # Message-layer depth (Phase 6), task #2 — accepts either
  # `in_reply_to_message_id` (the real column) or the friendlier
  # `in_reply_to` alias; the model's own in_reply_to_same_conversation
  # validation rejects a reference to a message outside this
  # conversation.
  def message_params
    permitted = params.require(:message).permit(:content, :content_type, :private, :in_reply_to_message_id, :in_reply_to, content_attributes: {})
    permitted[:in_reply_to_message_id] ||= permitted.delete(:in_reply_to) if permitted[:in_reply_to].present?
    permitted.except(:in_reply_to)
  end
end
