# Realtime event publishing -- see plan §5 (ucass-inbox-service-plan.md) and
# the UCASS project doc messenger-realtime-websocket-plan.md §2/§3a.
# inbox-api has no ActionCable; it publishes to NATS and socket-api fans
# out to connected frontend clients over Socket.IO.
SOCKET_API_URL = ENV.fetch("SOCKET_API_URL", "http://localhost:3020")
# Fixed here: this file used to publish bare subjects ("conversation.created",
# "message.created", ...) that nothing in socket-api ever subscribed to --
# NatsController only listens on the "socket.>" wildcard and only recognises
# three subjects (socket.emitRoom/emitSocket/emitSocketId), each expecting a
# { socketId, room, emitter, payload } envelope (see socket-api's
# src/utils/commonUtils.ts#subjectHandlerMap and
# src/controllers/SocketController.ts#emitRoom, which just does
# `io.to(room).emit(emitter, payload)`). Every publish below now goes out
# on subject "socket.emitRoom" with that envelope instead, room-keyed on
# the tenant's company_uuid -- which every connected agent already joins on
# `con` (socket-api's connectionRegister was given a matching join fix
# alongside this change, since companyUuid used to be validated but never
# actually joined as a room).
#
# Event name on the wire is 'omni-channel', matching the frontend's existing
# (previously dead) listener in socket-events-context.tsx, consumed today by
# the WhatsApp/Facebook/Instagram/Telegram sidebar + content components.
# Identifier choice (`chatId: display_id`, not `id`/`uuid`) matches what the
# real Floatchat-web-app/Chatwoot reference implementation puts on the wire
# (Conversation#push_event_data -> `id: display_id`) -- see plan §1g.
#
# Fire-and-forget: a NATS outage should never fail an API request.
class EventPublisher
  # Inbox#channel_type -> the frontend's channel_category string. Falls back
  # to a lowercased, "Channel::"-stripped guess for any type not listed here
  # (mirrors Inbox#name's own `channel_type.remove("Channel::")` fallback).
  CHANNEL_CATEGORIES = {
    "Channel::Whatsapp" => "whatsapp",
    "Channel::WhatsappInfobip" => "whatsapp",
    "Channel::FacebookPage" => "facebook",
    "Channel::Instagram" => "instagram",
    "Channel::Telegram" => "telegram",
    "Channel::WebWidget" => "web_widget",
    "Channel::Email" => "email",
    "Channel::Api" => "api",
    "Channel::RcsInfobip" => "rcs",
    "Channel::Sms" => "sms",
    "Channel::TwilioSms" => "sms"
  }.freeze

  def self.publish_raw(subject, payload)
    return unless defined?(NATS) && ENV["NATS_URL"].present?

    Thread.new do
      nc = NATS.connect(ENV.fetch("NATS_URL"))
      nc.publish(subject, payload.to_json)
      nc.close
    rescue StandardError => e
      Rails.logger.error("inbox-api: failed to publish #{subject}: #{e.message}")
    end
  end

  # The envelope socket-api's NatsController/SocketController actually
  # understand. `room` is the tenant's company_uuid -- see file header.
  def self.publish_to_company(company_uuid, emitter, payload)
    return if company_uuid.blank?

    publish_raw("socket.emitRoom", { room: company_uuid, emitter: emitter, payload: payload })
  end

  def self.channel_category_for(inbox)
    return if inbox.blank?

    CHANNEL_CATEGORIES[inbox.channel_type] || inbox.channel_type.to_s.remove("Channel::").downcase
  end

  def self.omni_details(conversation, event:)
    {
      channel_category: channel_category_for(conversation.inbox),
      chatId: conversation.display_id,
      event: event,
      inbox_id: conversation.inbox_id,
      account_id: conversation.company_uuid
    }
  end

  def self.publish_omni_channel_event(conversation, event)
    publish_to_company(
      conversation.company_uuid,
      "omni-channel",
      { omni_details: omni_details(conversation, event: event) }
    )
  end

  def self.conversation_created(conversation)
    publish_omni_channel_event(conversation, "conversation.created")
  end

  def self.message_created(message)
    publish_omni_channel_event(message.conversation, "message.created")
  end

  def self.message_updated(message)
    publish_omni_channel_event(message.conversation, "message.updated")
  end

  def self.conversation_status_changed(conversation)
    publish_omni_channel_event(conversation, "conversation.status_changed")
  end

  def self.conversation_assignee_changed(conversation)
    publish_omni_channel_event(conversation, "conversation.assignee_changed")
  end

  # Typing indicator (Chatwoot: Conversations::TypingStatusManager ->
  # ActionCableListener#conversation_typing_on/_off -> the dashboard's
  # 'conversation.typing_on'/'off' ActionCable events). This Rails app has
  # no ActionCable (see this file's header comment), so instead of
  # standing one up, this reuses a *different* piece of frontend plumbing
  # that already exists end-to-end and already reaches the same connected
  # agents: the Team/Direct chat feature's 'get-typing' socket listener
  # (frontend/src/context/socket-events-context.tsx's `chatEvents.TYPING`
  # handler, which populates its `typingList` store) and socket-api's
  # generic "socket.emitRoom" NATS relay (same one every other event in
  # this file already goes out on) -- `io.to(room).emit(emitter, payload)`
  # with emitter: "get-typing" lands on that exact listener with zero
  # frontend socket-plumbing changes needed.
  #
  # Payload shape has to stay exactly { chatId, <userUuid>: bool } --
  # the frontend reducer strips receiverId/socketId, pulls chatId out,
  # and blindly treats the *first remaining entry* as [userId, isTyping]
  # (built for a single-typist team-chat payload), so a third key would
  # corrupt that assumption. chatId is the conversation's real `id`
  # (matching the frontend's `Conversation.id`, see inbox-mappers.ts'
  # mapConversation -- NOT `display_id`, which is a different number
  # only used by the omni-channel event above).
  def self.conversation_typing(conversation, user_uuid, is_typing)
    return if user_uuid.blank?

    if is_typing
      Rails.cache.write(agent_typing_cache_key(conversation), true, expires_in: AGENT_TYPING_CACHE_TTL)
    else
      Rails.cache.delete(agent_typing_cache_key(conversation))
    end

    payload = { chatId: conversation.id.to_s }
    payload[user_uuid.to_s] = is_typing
    publish_to_company(conversation.company_uuid, "get-typing", payload)
  end

  # How long an "agent is typing" cache entry survives without a refresh
  # (see #conversation_typing above) before the widget's poll stops
  # seeing it -- longer than message-thread.tsx's own 1200ms idle
  # timeout so a normal typing pause between the agent's own on/off
  # toggles never flickers the widget's dots bubble off and back on
  # between two poll ticks (widget polls every 4s, see
  # public/widget/inbox-widget.html's POLL_INTERVAL_MS), but still short
  # enough to self-clear if an "off" toggle is ever lost (tab closed
  # mid-type, network blip) rather than sticking forever the way a plain
  # boolean column would.
  AGENT_TYPING_CACHE_TTL = 6.seconds

  def self.agent_typing_cache_key(conversation)
    "inbox-api:conversation:#{conversation.id}:agent_typing"
  end

  # Read side of #conversation_typing's cache write -- Api::WebhooksController
  # #web_widget_poll calls this on every poll tick (see its own comment)
  # since the widget has no socket connection to receive the live
  # "get-typing" broadcast above with.
  def self.agent_typing?(conversation)
    Rails.cache.exist?(agent_typing_cache_key(conversation))
  end

  # Typing indicator, contact -> agent direction (Chatwoot: the widget's
  # own typing-status toggle, e.g. widget/store/modules/conversation/
  # typingIndicator.js in the reference app, -> the SAME ActionCable
  # 'conversation.typing_on'/'off' events #conversation_typing above
  # mirrors for the agent -> agent/widget direction -- Chatwoot doesn't
  # distinguish who's typing on the wire, just conversation + user).
  #
  # This app's dashboard (unlike the widget) IS socket-connected, so this
  # stays a live-only broadcast -- no cache/poll fallback needed. Deliberately
  # a SEPARATE emitter ("contact-typing", not "get-typing"): #conversation_typing's
  # payload shape is constrained to exactly { chatId, <uuid>: bool } by a
  # frontend reducer built for a single dynamic key (see that method's own
  # comment) that a contact has no meaningful uuid to stand in for, and this
  # is a brand-new listener on the frontend anyway (see socket-events-context.tsx's
  # `contactTypingList`), so it can just carry an explicit `isTyping` key instead
  # of overloading that one.
  def self.contact_typing(conversation, is_typing)
    publish_to_company(conversation.company_uuid, "contact-typing", { chatId: conversation.id.to_s, isTyping: is_typing })
  end

  # RCS Broadcasting -- ported behavior from Floatchat-web-app's
  # Broadcasting::CampaignBroadcastService (ActionCable there; this app has
  # none, so it goes out the same NATS -> socket-api room this file already
  # uses for everything else -- see this file's own header comment). Emitter
  # name/payload shape match the reference's own
  # "broadcasting.campaign.updated" event so a future frontend listener can
  # be a near-verbatim port too.
  def self.broadcasting_campaign_updated(campaign, channel:)
    payload =
      if channel == "cascade"
        # Cascade counts recipients through the fallback chain, not sent/
        # delivered/failed per-message -- own field set rather than forcing
        # it into the RCS-shaped counters below.
        {
          total: campaign.total_recipients.to_i,
          in_progress: campaign.recipients_in_progress.to_i,
          delivered: campaign.recipients_delivered.to_i,
          exhausted: campaign.recipients_exhausted.to_i,
          cancelled: campaign.recipients_cancelled.to_i,
        }
      else
        total = campaign.total_count.to_i
        sent = campaign.try(:rcs_sent_count).to_i
        delivered = campaign.try(:delivered_count).to_i
        failed = campaign.try(:failed_count).to_i
        queued = [total - sent - delivered - failed, 0].max
        { total: total, queued: queued, sent: sent, delivered: delivered, failed: failed }
      end

    publish_to_company(campaign.company_uuid, "broadcasting.campaign.updated", {
      campaign_id: campaign.id,
      channel: channel,
      status: campaign.status,
    }.merge(payload))
  end

  # SMS Broadcasting — emitter names match Floatchat-web-app's ActionCable
  # events so the FE can listen for the same strings. Room is company_uuid.
  # Approve/reject is driven from admin-portal (internal APIs); these events
  # notify the tenant dashboard when status changes.
  def self.dlt_entity_updated(entity)
    publish_to_company(
      entity.company_uuid,
      "broadcasting.dlt_entity.updated",
      entity.as_api_json
    )
  end

  def self.sms_sender_id_updated(sender)
    publish_to_company(
      sender.company_uuid,
      "broadcasting.sender_id.updated",
      sender.as_api_json
    )
  end

  def self.sms_template_updated(template)
    publish_to_company(
      template.company_uuid,
      "broadcasting.sms_template.updated",
      template.as_api_json
    )
  end

  # RCS sender review (rcs-sender-super-admin-only.md) -- same "notify the
  # tenant dashboard, approve/reject itself is driven from admin-portal"
  # shape as dlt_entity_updated/sms_sender_id_updated/sms_template_updated
  # above, published from Api::Internal::RcsSendersController.
  def self.rcs_sender_updated(channel)
    publish_to_company(
      channel.company_uuid,
      "broadcasting.rcs_sender.updated",
      channel.as_admin_json
    )
  end

  # Notification subsystem -- this file's header comment used to describe
  # only the "live UI update" (omni-channel/typing) side of this app's
  # realtime plumbing; nothing here ever wrote a persisted notification
  # a header bell could show later, or posted through when the recipient
  # wasn't already looking at the exact conversation. Ported from
  # Floatchat-web-app's NotificationBuilder/notification-type listeners
  # (referenced in each method's own comment), narrowed to what this
  # service can actually resolve: no local Users/roles table (plan §3a),
  # so "account admins" and any role-based fan-out are dropped everywhere
  # Chatwoot's own version includes them -- only inbox members/assignee/
  # participants/mentioned-uuid, all already-known uuids this service can
  # reach through Inbox/Conversation associations without a cross-service
  # lookup.
  SOCKET_API_URL = ENV.fetch("SOCKET_API_URL", "http://localhost:3000")

  # Chatwoot: Conversation#notify_conversation_creation -- notifies every
  # member of the inbox a brand-new conversation landed on. A no-op (not
  # merely an empty broadcast) when the inbox has no members: there is
  # nobody to tell, and #broadcast_notification is never even reached.
  def self.notify_conversation_created(conversation)
    member_uuids = conversation.inbox&.member_uuids
    return if member_uuids.blank?

    description = "A new conversation with #{conversation.contact_display_name || 'a contact'} needs attention"
    broadcast_notification(conversation, member_uuids, description)
  end

  # Chatwoot: NotificationListener#assignee_changed (assignment_changed
  # notification type). Conversation#notify_new_assignee's own `if:` guard
  # already excludes a self-assignment before this is ever called, so
  # there's no self-notify check to repeat here.
  def self.notify_conversation_assignment(conversation)
    return if conversation.assignee_uuid.blank?

    description = "A conversation with #{conversation.contact_display_name || 'a contact'} was assigned to you"
    broadcast_notification(conversation, [conversation.assignee_uuid], description)
  end

  # Chatwoot: NotificationListener#message_created (conversation_creation/
  # assigned_conversation_new_message notification types) -> notifiable?
  # (incoming? || outgoing?, never a private note -- see Message's own
  # `if:` guard on the after_create_commit that calls this). Notifies the
  # assignee plus explicit conversation participants -- deliberately never
  # the team or the whole inbox (Chatwoot's own real behavior: a message
  # only fans out that wide once, at conversation CREATION, via
  # #notify_conversation_created above; after that, only people actually
  # on the thread hear about new messages). Always excludes the message's
  # own sender, so an agent never gets notified about their own reply.
  def self.notify_agents_of_new_message(message)
    conversation = message.conversation
    recipient_uuids = ([conversation.assignee_uuid] + conversation.participant_uuids).compact.uniq
    recipient_uuids -= [message.sender_uuid]
    return if recipient_uuids.blank?

    verb = message.incoming? ? "sent a new message" : "replied"
    description = "#{conversation.contact_display_name || 'A contact'} #{verb} in a conversation you're following"
    broadcast_notification(conversation, recipient_uuids, description)
  end

  # Chatwoot: NOTIFICATION_TYPES[:conversation_mention], built by
  # NotificationBuilder from Messages::MentionService (this app's
  # MentionService, see that service's own updated comment).
  def self.notify_conversation_mention(conversation, user_uuid)
    return if user_uuid.blank?

    description = "You were mentioned in a conversation with #{conversation.contact_display_name || 'a contact'}"
    broadcast_notification(conversation, [user_uuid], description)
  end

  # Chatwoot: SlaMetricLog#create_notifications, admin half dropped (see
  # that model's own comment). A breach with no assignee has nobody local
  # to tell -- same "no Users/roles table" limitation every other method
  # here already works within.
  def self.notify_sla_missed(sla_metric_log)
    conversation = sla_metric_log.sla_session&.conversation
    return if conversation.blank? || conversation.assignee_uuid.blank?

    description = "An SLA was missed on a conversation with #{conversation.contact_display_name || 'a contact'}"
    broadcast_notification(conversation, [conversation.assignee_uuid], description)
  end

  # Shared fan-out every notify_* method above funnels through --
  # de-duplicates/drops blanks once here rather than in each caller, then
  # posts one notification per recipient via #notify_agent.
  def self.broadcast_notification(conversation, user_uuids, description)
    Array(user_uuids).compact.uniq.each { |uuid| notify_agent(uuid, conversation, description) }
  end

  # Posts a single header-bell notification for one agent. Mirrors
  # captain-api's own handoff_notify.py#_push_header_bell (same
  # "default-api/socket-api owns the bell, this service just asks it to
  # write a row" split, same fire-and-forget philosophy as this file's own
  # header comment: a notification-service outage must never fail the
  # request that triggered it).
  def self.notify_agent(user_uuid, conversation, description)
    return if user_uuid.blank?

    notification_connection.post("#{SOCKET_API_URL}/api/v1/notification-send") do |req|
      req.headers["Content-Type"] = "application/json"
      req.body = {
        user_uuid: user_uuid,
        company_uuid: conversation.company_uuid,
        description: description,
        chatId: conversation.display_id,
      }.to_json
    end
  rescue StandardError => e
    Rails.logger.error("inbox-api: notify_agent failed for #{user_uuid}: #{e.message}")
  end

  def self.notification_connection
    Faraday.new do |f|
      f.adapter Faraday.default_adapter
    end
  end

  def self.sms_campaign_updated(campaign)
    publish_to_company(
      campaign.company_uuid,
      "broadcasting.campaign.updated",
      {
        "campaign_id" => campaign.id,
        "channel" => "sms",
        "status" => campaign.status,
        "total" => campaign.total_recipients,
        "sent" => campaign.sent_count,
        "delivered" => campaign.delivered_count,
        "failed" => campaign.failed_count
      }.merge(campaign.as_api_json)
    )
  end
end
