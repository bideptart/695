# Extracted from Api::WebhooksController (Phase 7, task #5) so IMAP
# polling (lib/tasks/fetch_imap_emails.rake) can build inbound
# Conversations/Messages exactly the way every provider webhook already
# does, without duplicating conversation-lookup/reuse or Message-
# building logic outside a controller action. Api::WebhooksController's
# own `find_or_create_conversation!`/`create_incoming_message!`/
# `reuse_conversation?` are now thin delegators to the class methods
# here — every existing webhook action's call sites are unchanged.
#
# `find_or_create_email_conversation!` is new (task #5's threading-
# strategy addition) — every other inbound path still calls
# `find_or_create_conversation!` directly, unchanged.
class InboundMessageBuilder
  # `identifier_type:` values that route through ContactApiService's
  # non-phone path (#find_or_create_by_identifier!, backed by
  # contact-api's `POST /contact/find-or-create`) — see
  # #resolve_contact_uuid below and ContactApiService's own header
  # comment for the full picture. `:phone` is handled separately (the
  # original, still-unchanged #find_or_create_by_phone! path); anything
  # not in either set (the default, `:opaque`) keeps storing the raw
  # provider address as-is, same as before this fix.
  NON_PHONE_CONTACT_API_TYPES = %i[email facebook instagram telegram web_widget].freeze

  class << self
    # `identifier_type:` — `:phone` and the NON_PHONE_CONTACT_API_TYPES
    # set (`:email`/`:facebook`/`:instagram`/`:telegram`/`:web_widget`)
    # both route through ContactApiService (real contact-api
    # find-or-create — see its header comment for exactly which
    # channels pass which type, and why two different contact-api
    # endpoints are involved); everything else (the default, `:opaque`)
    # keeps the pre-existing behavior of storing the raw provider
    # address as-is. Resolution only happens once, inside
    # `find_or_create_by!`'s create block — a second message from an
    # already-known `source_id` reuses the `contact_uuid` stored on
    # that ContactInbox rather than re-calling contact-api every time.
    # `social:` -- optional Hash of social handles for the sender
    # (e.g. `{ instagram: "jane.doe" }`, `{ telegram: "janedoe" }`),
    # saved on the contact-api contact's `social` sub-document. Mirrors
    # Floatchat-web-app storing `social_profiles` for contacts created
    # from Instagram/Facebook/Telegram.
    def find_or_create_conversation!(inbox, contact_uuid:, source_id:, identifier_type: :opaque, display_name: nil, social: nil, force_new: false)
      contact_inbox = ContactInbox.find_or_create_by!(inbox: inbox, source_id: source_id) do |ci|
        ci.contact_uuid = resolve_contact_uuid(inbox, contact_uuid: contact_uuid, identifier_type: identifier_type, display_name: display_name, social: social)
        display_name = display_name.presence || ContactApiService.last_resolved_name(ci.contact_uuid)
        # Local, best-effort cache (see ContactInbox#display_name's own
        # migration comment) -- covers the opaque-id channels (Facebook/
        # Instagram/Telegram) where resolve_contact_uuid above never calls
        # contact-api at all, so nothing else would ever remember this
        # name. Harmless to set for phone-keyed channels too (WhatsApp
        # already passes its own profile name here) -- just a redundant
        # local copy of what contact-api holds for those.
        ci.display_name = display_name if display_name.present?
      end
      heal_contact_inbox!(contact_inbox, inbox, raw_identifier: contact_uuid, identifier_type: identifier_type, display_name: display_name, social: social)
      sync_contact_social!(contact_inbox, inbox, identifier_type: identifier_type, social: social)

      if !force_new
        conversation = contact_inbox.current_conversation
        return conversation if conversation.present? && reuse_conversation?(inbox, conversation)
      end

      conversation = create_conversation_with_display_id_retry!(
        company_uuid: inbox.company_uuid,
        inbox_id: inbox.id,
        contact_inbox_id: contact_inbox.id,
        contact_uuid: contact_inbox.contact_uuid,
      )
      EventPublisher.conversation_created(conversation)
      # Phase 7, task #6 — outbound webhook fan-out, wired in alongside
      # EventPublisher (see WebhookDeliveryService's header comment).
      WebhookDeliveryService.deliver("conversation_created", conversation.as_json, company_uuid: conversation.company_uuid, inbox_id: conversation.inbox_id)
      conversation
    end

    # Conversation#set_display_id does max(display_id)+1 with no lock, so two
    # concurrent creates for the same company can collide on the unique
    # (company_uuid, display_id) index. Retry with a fresh display_id rather
    # than surfacing PG::UniqueViolation to callers (email campaigns were
    # failing entire SMTP sends on this).
    def create_conversation_with_display_id_retry!(attrs)
      attempts = 0
      begin
        attempts += 1
        Conversation.create!(attrs)
      rescue ActiveRecord::RecordNotUnique => e
        raise if attempts >= 5
        raise unless e.message.include?("display_id") || e.message.include?("index_conversations_on_company_uuid_and_display_id")

        retry
      end
    end

    # Phase 7, task #5 — email threading strategies, tried in order:
    #   1. In-Reply-To header — the email this new one is a direct reply
    #      to. Looked up by the stored `email_message_id` (see
    #      #create_incoming_message!'s `external_source_ids:` kwarg) on
    #      an existing Message scoped to this inbox.
    #   2. References header — same lookup, tried against every id in
    #      the References chain (oldest-first per RFC 5322), in case the
    #      direct parent was never captured (an out-of-thread reply, or
    #      a message from before this feature existed).
    #   3. Fallback — the original contact-based lookup
    #      (#find_or_create_conversation!, keyed on the sender's email
    #      address via ContactInbox#source_id), completely unchanged.
    # Only Api::WebhooksController#email / the IMAP rake task call this;
    # every non-email inbound path keeps calling
    # #find_or_create_conversation! directly — there's no In-Reply-To/
    # References concept on WhatsApp/Telegram/etc.
    def find_or_create_email_conversation!(inbox, contact_uuid:, source_id:, in_reply_to: nil, references: [], display_name: nil)
      candidate_ids = [in_reply_to, *Array(references)].compact_blank.map { |id| normalize_message_id(id) }

      candidate_ids.each do |message_id|
        parent = Message.where(inbox_id: inbox.id)
                         .where("external_source_ids->>'email_message_id' = ?", message_id)
                         .first
        return parent.conversation if parent
      end

      # If we fell through to here, this email has no parent in our system.
      # It's a completely new thread, so force a new conversation instead of
      # lumping it into this contact's previous (unrelated) conversation.
      find_or_create_conversation!(inbox, contact_uuid: contact_uuid, source_id: source_id, identifier_type: :email, display_name: display_name, force_new: true)
    end

    # Chatwoot: ContactInboxWithConversationBuilder's conversation-reuse
    # check, expanded to also honor Inbox#lock_to_single_conversation /
    # Inbox#allow_messages_after_resolved (both previously-inert columns
    # — settable via the API but never enforced anywhere until an
    # earlier phase's fix). Not to be confused with
    # Message#reopen_conversation! (a separate, later mechanism: once a
    # conversation is *chosen* here, that method is what actually flips
    # a resolved/snoozed conversation back to open when a new message
    # lands on it — see its own header comment in message.rb). This
    # only decides which conversation gets picked/created in the first
    # place:
    #   - lock_to_single_conversation: always reuse the contact's most
    #     recent conversation on this inbox, whatever its status — a
    #     contact locked to a single thread never gets a second one.
    #   - otherwise, a resolved conversation is reused only when
    #     allow_messages_after_resolved is on; when it's off, a resolved
    #     thread stays closed and a genuinely new conversation is
    #     started instead (matches Chatwoot's own inbox-level toggle of
    #     the same name).
    #   - otherwise (open/pending/snoozed) — original behavior: reuse
    #     it.
    def reuse_conversation?(inbox, conversation)
      return true if inbox.lock_to_single_conversation?
      return inbox.allow_messages_after_resolved? if conversation.resolved?

      true
    end

    # `uploads:` — raw uploaded files (multipart, Web Widget/Email/API
    # channels). `external_refs:` — provider-hosted media references
    # already resolved to a URL (WhatsApp/Messenger/Instagram/Telegram),
    # each `{file_type:, external_url:, fallback_title: nil}`.
    # `source_id:` — the provider's own message id, when the webhook
    # payload carries one worth persisting for later correlation
    # (Telegram's `edited_message` lookup keys off this; other channels
    # leave it nil). `content_attributes:` — Instagram story-mention/
    # story-reply metadata (`story_sender`/`story_id`); blank for every
    # other inbound path. `external_source_ids:` — Phase 7, task #5,
    # new: a hash merged onto the jsonb `external_source_ids` column;
    # the email inbound path (webhook and IMAP alike) sets
    # `{"email_message_id" => "<...>"}` here so a later reply's
    # In-Reply-To/References headers can find this message again (see
    # #find_or_create_email_conversation! above). Every other inbound
    # path leaves this `{}`, same as before this task.
    def create_incoming_message!(conversation, content:, sender_uuid:, additional_attributes: {}, content_attributes: {}, uploads: [], external_refs: [], source_id: nil, external_source_ids: {}, skip_reopen: false)
      message = conversation.messages.build(
        company_uuid: conversation.company_uuid,
        inbox_id: conversation.inbox_id,
        sender_type: "contact",
        sender_uuid: sender_uuid,
        message_type: :incoming,
        content: content,
        additional_attributes: additional_attributes,
        content_attributes: content_attributes,
        source_id: source_id,
        external_source_ids: external_source_ids,
        skip_reopen: skip_reopen
      )
      uploads.each do |uploaded|
        if uploaded.is_a?(Hash)
          message.attachments.build(company_uuid: conversation.company_uuid, file: uploaded, file_type: FileTypeHelper.infer(uploaded[:content_type]))
        else
          message.attachments.build(company_uuid: conversation.company_uuid, file: uploaded, file_type: FileTypeHelper.infer(uploaded.content_type))
        end
      end
      external_refs.each do |ref|
        # Refs that carry `auth` point at credential-gated provider media (Twilio /
        # WhatsApp Cloud / Infobip): fetch and store the file locally so the browser
        # can display it. If the download fails, keep the bare link as before.
        downloaded = MediaDownloadService.fetch(ref[:external_url], auth: ref[:auth], content_type: ref[:mime_type], filename: ref[:filename]) if ref[:auth].present?
        if downloaded
          message.attachments.build(company_uuid: conversation.company_uuid, file_type: ref[:file_type], fallback_title: ref[:fallback_title],
                                    file: { io: downloaded.io, filename: downloaded.filename, content_type: downloaded.content_type })
        else
          message.attachments.build(company_uuid: conversation.company_uuid, file_type: ref[:file_type], external_url: ref[:external_url], fallback_title: ref[:fallback_title])
        end
      end
      message.save!
      conversation.update_last_activity!
      EventPublisher.message_created(message)
      # Phase 7, task #6 — outbound webhook fan-out, wired in alongside
      # EventPublisher (see WebhookDeliveryService's header comment).
      WebhookDeliveryService.deliver("message_created", message.as_json, company_uuid: message.company_uuid, inbox_id: message.inbox_id)
      message
    end

    # RFC 5322 Message-IDs are conventionally angle-bracketed
    # (`<abc@host>`); normalize so a lookup finds a message regardless
    # of whether the id was stored/passed with or without them. Public
    # (not just used internally by #find_or_create_email_conversation!)
    # so callers building `external_source_ids: {"email_message_id" =>
    # ...}` for #create_incoming_message! normalize the SAME way at
    # write time (Api::WebhooksController#email, the IMAP rake task) —
    # otherwise a stored id with angle brackets would never match a
    # looked-up id without them.
    def normalize_message_id(id)
      id.to_s.strip.delete_prefix("<").delete_suffix(">")
    end

    # Was: "contact-api can only create a contact from a phone number
    # today" — real when written (ContactApiService's header comment
    # documents exactly why), fixed now: contact-api's `POST
    # /contact/find-or-create` handles every identifier type below, not
    # just phone. Failures here — contact-api unreachable,
    # CONTACT_API_URL unset, an unexpected response shape — never block
    # message ingestion: they fall back to the raw identifier (the
    # pre-existing behavior for every channel, before any of this
    # existed), logged as a warning, rather than turning a webhook
    # delivery into a 5xx because a secondary enrichment call failed.
    def resolve_contact_uuid(inbox, contact_uuid:, identifier_type:, display_name:, social: nil)
      return resolve_phone_contact_uuid(inbox, contact_uuid: contact_uuid, display_name: display_name) if identifier_type == :phone
      return resolve_identifier_contact_uuid(inbox, contact_uuid: contact_uuid, identifier_type: identifier_type, display_name: display_name, social: social) if NON_PHONE_CONTACT_API_TYPES.include?(identifier_type)

      contact_uuid
    end

    # PRODUCTION FIX ("Unknown Contact"): a ContactInbox created while
    # contact-api resolution was failing kept the raw provider address
    # (a phone number, a visitor id) as its contact_uuid forever, because
    # resolution only ever ran inside find_or_create_by!'s create block.
    # Every later message from that sender reused the broken row, so the
    # conversation could never show a real contact. Now, whenever an
    # existing ContactInbox still holds a non-contact-api id, the next
    # inbound message retries resolution and, on success, relinks the
    # ContactInbox and all its conversations. Also backfills a missing
    # local display_name. Never raises -- enrichment must not block
    # message ingestion.
    def heal_contact_inbox!(contact_inbox, inbox, raw_identifier:, identifier_type:, display_name:, social: nil)
      return if contact_inbox.previously_new_record?

      updates = {}
      updates[:display_name] = display_name if display_name.present? && contact_inbox.display_name.blank?

      resolvable = identifier_type == :phone || NON_PHONE_CONTACT_API_TYPES.include?(identifier_type)
      if resolvable && !ContactApiService.contact_api_id?(contact_inbox.contact_uuid) && heal_attempt_allowed?(contact_inbox)
        resolved = resolve_contact_uuid(inbox, contact_uuid: raw_identifier, identifier_type: identifier_type, display_name: display_name, social: social)
        if ContactApiService.contact_api_id?(resolved)
          updates[:contact_uuid] = resolved
          fallback_name = ContactApiService.last_resolved_name(resolved)
          updates[:display_name] ||= fallback_name if contact_inbox.display_name.blank? && fallback_name.present?
        end
      end
      return if updates.empty?

      contact_inbox.update_columns(updates.merge(updated_at: Time.current))
      if updates[:contact_uuid]
        contact_inbox.conversations.update_all(contact_uuid: updates[:contact_uuid], updated_at: Time.current)
        Rails.logger.info("[InboundMessageBuilder] relinked contact_inbox=#{contact_inbox.id} to contact-api contact #{updates[:contact_uuid]}")
      end
    rescue StandardError => e
      Rails.logger.warn("[InboundMessageBuilder] heal_contact_inbox! failed for contact_inbox=#{contact_inbox&.id}: #{e.class}: #{e.message}")
    end

    # Social handles for contacts that already existed before social
    # saving was added (or whose first message came in without them):
    # pushes `social` to contact-api for the ContactInbox's already-linked
    # contact (looked up by its contact-api id, so never a duplicate) --
    # contact-api only fills social keys that are still empty. Done at
    # most once per sender (see #social_synced?), and never raises.
    def sync_contact_social!(contact_inbox, inbox, identifier_type:, social:)
      return if social.blank?
      return unless NON_PHONE_CONTACT_API_TYPES.include?(identifier_type)
      return unless ContactApiService.contact_api_id?(contact_inbox.contact_uuid)
      # Brand-new sender: `social` already went out with the create call.
      return mark_social_synced!(inbox, contact_inbox.source_id) if contact_inbox.previously_new_record?
      return if social_synced?(inbox, contact_inbox.source_id)

      ContactApiService.find_or_create_by_identifier!(
        contact_uuid: contact_inbox.contact_uuid,
        external_id: identifier_type == :email ? nil : contact_inbox.source_id,
        external_id_type: identifier_type == :email ? nil : identifier_type,
        email: identifier_type == :email ? contact_inbox.source_id : nil,
        social: social,
        company_uuid: inbox.company_uuid,
        db_name: tenant_db_name(inbox),
        user_uuid: inbox.created_by_user_uuid,
      )
      mark_social_synced!(inbox, contact_inbox.source_id)
    rescue StandardError => e
      Rails.logger.warn("[InboundMessageBuilder] sync_contact_social! failed for contact_inbox=#{contact_inbox&.id}: #{e.class}: #{e.message}")
    end

    def social_synced?(inbox, source_id)
      Rails.cache.read(social_sync_key(inbox, source_id)).present?
    rescue StandardError
      false
    end

    def mark_social_synced!(inbox, source_id)
      Rails.cache.write(social_sync_key(inbox, source_id), true, expires_in: 30.days)
    rescue StandardError
      nil
    end

    def social_sync_key(inbox, source_id)
      "inbox-api:contact-social:#{inbox.id}:#{source_id}"
    end

    # At most one re-resolution attempt per ContactInbox every 5 minutes,
    # so a contact-api outage doesn't add a failing call to every message.
    def heal_attempt_allowed?(contact_inbox)
      key = "inbox-api:contact-heal:#{contact_inbox.id}"
      return false if Rails.cache.read(key)

      Rails.cache.write(key, true, expires_in: 5.minutes)
      true
    rescue StandardError
      true
    end

    # contact-api is per-tenant (X-db-name); inboxes provisioned before
    # db_name was captured (or by a caller that didn't send it) have it
    # blank, which made every contact-api call for them fail. Borrow it
    # from any sibling inbox of the same company and persist it.
    def tenant_db_name(inbox)
      return inbox.db_name if inbox.db_name.present?

      sibling = Inbox.where(company_uuid: inbox.company_uuid).where.not(db_name: [nil, ""]).pick(:db_name)
      inbox.update_column(:db_name, sibling) if sibling.present?
      sibling
    rescue StandardError
      inbox.db_name
    end

    def resolve_phone_contact_uuid(inbox, contact_uuid:, display_name:)
      ContactApiService.find_or_create_by_phone!(
        phone: contact_uuid,
        company_uuid: inbox.company_uuid,
        db_name: tenant_db_name(inbox),
        user_uuid: inbox.created_by_user_uuid,
        display_name: display_name,
      )
    rescue ContactApiService::ContactApiError => e
      Rails.logger.warn("[InboundMessageBuilder] contact-api find-or-create failed for #{contact_uuid}: #{e.message} — falling back to raw identifier as contact_uuid")
      contact_uuid
    end

    # `contact_uuid` here is still the raw provider address at call
    # time (an email address, a Facebook PSID, an Instagram IGSID, a
    # Telegram chat id, a generated Web Widget visitor id) — same
    # convention #resolve_phone_contact_uuid above already uses for
    # phone, replaced with contact-api's real id on success.
    def resolve_identifier_contact_uuid(inbox, contact_uuid:, identifier_type:, display_name:, social: nil)
      sym_type = identifier_type.to_sym
      email = sym_type == :email ? contact_uuid : nil
      external_id = sym_type == :email ? nil : contact_uuid
      external_id_type = sym_type == :email ? nil : identifier_type

      ContactApiService.find_or_create_by_identifier!(
        email: email,
        external_id: external_id,
        external_id_type: external_id_type,
        company_uuid: inbox.company_uuid,
        db_name: tenant_db_name(inbox),
        user_uuid: inbox.created_by_user_uuid,
        display_name: display_name,
        social: social,
      )
    rescue ContactApiService::ContactApiError => e
      Rails.logger.warn("[InboundMessageBuilder] contact-api find-or-create failed for #{contact_uuid} (#{identifier_type}): #{e.message} — falling back to raw identifier as contact_uuid")
      contact_uuid
    end
  end
end
