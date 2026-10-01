# One-shot repair for conversations showing "Unknown Contact".
#
# Before the ContactApiService phone fix, every phone-keyed inbound
# message (RCS / WhatsApp / SMS) failed to link to contact-api and stored
# the raw phone number as contact_uuid. This walks every ContactInbox
# whose contact_uuid is not a real contact-api id (24-hex Mongo ObjectId),
# find-or-creates the contact in contact-api (name = phone number, same
# as Floatchat-web-app), and relinks the ContactInbox + its conversations.
# Safe to re-run: already-linked rows are skipped, contact-api's
# find-or-create is idempotent.
#
#   bundle exec rake contacts:backfill
#   DRY_RUN=1 bundle exec rake contacts:backfill
#   COMPANY_UUID=<uuid> bundle exec rake contacts:backfill
namespace :contacts do
  desc "Create/link contact-api contacts for ContactInboxes still holding a raw phone/id"
  task backfill: :environment do
    identifier_types = {
      "Channel::RcsInfobip" => :phone,
      "Channel::WhatsappInfobip" => :phone,
      "Channel::Whatsapp" => :phone,
      "Channel::Sms" => :phone,
      "Channel::TwilioSms" => :phone,
      "Channel::Email" => :email,
      "Channel::FacebookPage" => :facebook,
      "Channel::Instagram" => :instagram,
      "Channel::Telegram" => :telegram,
    }
    dry_run = ENV["DRY_RUN"].present?
    stats = Hash.new(0)

    scope = ContactInbox.joins(:inbox).where(inboxes: { channel_type: identifier_types.keys })
    scope = scope.where(inboxes: { company_uuid: ENV["COMPANY_UUID"] }) if ENV["COMPANY_UUID"].present?
    scope = scope.where.not("contact_inboxes.contact_uuid ~ ?", "^[0-9a-fA-F]{24}$")

    scope.includes(:inbox).find_each do |ci|
      inbox = ci.inbox
      type = identifier_types[inbox.channel_type]
      raw = ci.source_id.to_s.sub(/\Awhatsapp:/, "")
      display_name = ci.display_name.presence
      if type == :phone
        digits = raw.gsub(/\D/, "")
        display_name ||= "+#{digits}" if digits.present?
      end

      if dry_run
        puts "[dry-run] contact_inbox=#{ci.id} inbox=#{inbox.id} (#{inbox.channel_type}) #{raw} -> would resolve as #{type}"
        stats[:would_resolve] += 1
        next
      end

      resolved = InboundMessageBuilder.resolve_contact_uuid(inbox, contact_uuid: raw, identifier_type: type, display_name: display_name)
      if ContactApiService.contact_api_id?(resolved)
        ci.update_columns(contact_uuid: resolved, display_name: ci.display_name.presence || display_name, updated_at: Time.current)
        n = ci.conversations.update_all(contact_uuid: resolved, updated_at: Time.current)
        puts "linked contact_inbox=#{ci.id} #{raw} -> #{resolved} (#{n} conversation(s))"
        stats[:linked] += 1
      else
        puts "FAILED contact_inbox=#{ci.id} inbox=#{inbox.id} #{raw} (see log for contact-api error)"
        stats[:failed] += 1
      end
    end

    # Website (web widget) conversations: source_id is a session key, not
    # an address, so they need their own pass. Uses whatever the visitor
    # typed into the chat (collected_name / collected_email on their
    # messages) to name the conversation and to find-or-create a real
    # contact when the stored contact_uuid is only a local visitor id.
    ContactInbox.joins(:inbox).where(inboxes: { channel_type: "Channel::WebWidget" })
                .yield_self { |s| ENV["COMPANY_UUID"].present? ? s.where(inboxes: { company_uuid: ENV["COMPANY_UUID"] }) : s }
                .includes(:inbox).find_each do |ci|
      needs_contact = !ContactApiService.contact_api_id?(ci.contact_uuid)
      next unless needs_contact || ci.display_name.blank?

      attrs = Message.where(conversation_id: ci.conversations.select(:id), message_type: Message.message_types[:incoming])
                     .order(created_at: :desc).limit(50).pluck(:additional_attributes)
      collected_name = attrs.map { |a| a.is_a?(Hash) ? a["collected_name"].to_s.strip : "" }.find(&:present?)
      collected_email = attrs.map { |a| a.is_a?(Hash) ? a["collected_email"].to_s.strip : "" }.find(&:present?)

      if dry_run
        puts "[dry-run] web contact_inbox=#{ci.id} needs_contact=#{needs_contact} name=#{collected_name.inspect} email=#{collected_email.inspect}"
        next
      end

      updates = {}
      if needs_contact
        begin
          resolved = ContactApiService.find_or_create_by_identifier!(
            external_id: ci.contact_uuid, external_id_type: :web_widget, email: collected_email,
            company_uuid: ci.inbox.company_uuid, db_name: InboundMessageBuilder.tenant_db_name(ci.inbox),
            user_uuid: ci.inbox.created_by_user_uuid, display_name: collected_name,
          )
          updates[:contact_uuid] = resolved if ContactApiService.contact_api_id?(resolved)
        rescue ContactApiService::ContactApiError => e
          puts "FAILED web contact_inbox=#{ci.id}: #{e.message}"
          stats[:failed] += 1
        end
      end
      if ci.display_name.blank?
        name = collected_name.presence || collected_email.presence ||
               (updates[:contact_uuid] && ContactApiService.last_resolved_name(updates[:contact_uuid]))
        updates[:display_name] = name if name.present?
      end
      next if updates.empty?

      ci.update_columns(updates.merge(updated_at: Time.current))
      ci.conversations.update_all(contact_uuid: updates[:contact_uuid], updated_at: Time.current) if updates[:contact_uuid]
      puts "web contact_inbox=#{ci.id} -> #{updates.inspect}"
      stats[:web_updated] += 1
    end

    puts "done: #{stats.to_h.inspect}"
  end

  # Verifies inbox-api -> default-api -> contact-api end to end for one
  # inbox, printing exactly where it breaks. Creates (or finds) a single
  # test contact named "Inbox API Check".
  #
  #   INBOX_ID=<id> bundle exec rake contacts:check
  desc "Diagnose contact creation (config + a real find-or-create call)"
  task check: :environment do
    inbox = ENV["INBOX_ID"].present? ? Inbox.find(ENV["INBOX_ID"]) : Inbox.order(:id).last
    abort "no inbox found" unless inbox

    puts "inbox=#{inbox.id} (#{inbox.channel_type}) company=#{inbox.company_uuid}"
    puts "inbox.db_name=#{inbox.db_name.inspect} -> using #{InboundMessageBuilder.tenant_db_name(inbox).inspect}"
    puts "PRIVATE_CALL_SECRET set? #{ENV['PRIVATE_CALL_SECRET'].present?}"
    puts "base URLs tried in order: #{ContactApiService.send(:base_urls).inspect}"

    id = ContactApiService.find_or_create_by_identifier!(
      external_id: "inbox-api-check-#{inbox.company_uuid}", external_id_type: :web_widget,
      company_uuid: inbox.company_uuid, db_name: InboundMessageBuilder.tenant_db_name(inbox),
      user_uuid: inbox.created_by_user_uuid, display_name: "Inbox API Check",
    )
    puts "OK -- contact-api contact id: #{id}"
  rescue ContactApiService::ContactApiError => e
    puts "FAILED -- #{e.message}"
    puts "401 => PRIVATE_CALL_SECRET differs from default-api's; 400 => db_name blank; " \
         "404/403 on every URL => point DEFAULT_API_URL at default-api (e.g. http://host.docker.internal:3000)"
  end
end

# Backfill social handles (Instagram @username, Telegram id, Facebook
# PSID) onto contact-api contacts created from those channels before
# social saving existed. Existing values are never overwritten --
# contact-api only fills empty social keys.
#
#   bundle exec rake contacts:backfill_social
#   DRY_RUN=1 COMPANY_UUID=<uuid> bundle exec rake contacts:backfill_social
namespace :contacts do
  desc "Save social handles on contact-api contacts from Facebook/Instagram/Telegram"
  task backfill_social: :environment do
    types = { "Channel::FacebookPage" => :facebook, "Channel::Instagram" => :instagram, "Channel::Telegram" => :telegram }
    dry_run = ENV["DRY_RUN"].present?
    stats = Hash.new(0)

    scope = ContactInbox.joins(:inbox).where(inboxes: { channel_type: types.keys })
    scope = scope.where(inboxes: { company_uuid: ENV["COMPANY_UUID"] }) if ENV["COMPANY_UUID"].present?
    scope = scope.where("contact_inboxes.contact_uuid ~ ?", "^[0-9a-fA-F]{24}$")

    scope.includes(:inbox).find_each do |ci|
      inbox = ci.inbox
      type = types[inbox.channel_type]
      handle = ci.source_id.to_s
      if type == :instagram
        channel = inbox.channel
        profile = channel && MetaSenderProfileLookupService.fetch_profile(sender_id: ci.source_id, access_token: channel.access_token,
                                                                          channel_class: channel.class)
        handle = profile&.dig(:username).presence || handle
      end
      social = { type => handle }

      if dry_run
        puts "[dry-run] contact_inbox=#{ci.id} contact=#{ci.contact_uuid} -> social #{social.inspect}"
        stats[:would_update] += 1
        next
      end

      begin
        ContactApiService.find_or_create_by_identifier!(
          contact_uuid: ci.contact_uuid, external_id: ci.source_id, external_id_type: type, social: social,
          company_uuid: inbox.company_uuid, db_name: InboundMessageBuilder.send(:tenant_db_name, inbox),
          user_uuid: inbox.created_by_user_uuid
        )
        InboundMessageBuilder.mark_social_synced!(inbox, ci.source_id)
        puts "updated contact=#{ci.contact_uuid} social #{social.inspect}"
        stats[:updated] += 1
      rescue StandardError => e
        puts "FAILED contact_inbox=#{ci.id}: #{e.message}"
        stats[:failed] += 1
      end
    end

    puts "done: #{stats.inspect}"
  end
end
