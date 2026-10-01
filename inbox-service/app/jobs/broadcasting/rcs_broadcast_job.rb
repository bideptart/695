# Ported from Floatchat-web-app's
# app/workers/broadcasting/rcs_broadcast_worker.rb (Sidekiq::Worker there;
# ActiveJob here -- see RcsBroadcastLaunchJob's header comment). Billing is
# dropped (see Broadcasting::Rcs::BulkSendService's header comment) -- this
# job only sends and records the outcome.
#
# Sends a single RCS message to one recipient in a broadcast campaign, then
# best-effort mirrors it into the recipient's conversation thread (same
# `InboundMessageBuilder`/`Message` path an inbound webhook would use) so
# the RCS inbox shows broadcast sends alongside 2-way chat, matching the
# reference app's own `create_outbound_message`.
#
# Paced against Broadcasting::CompanyRateLimiter's :rcs budget -- unlike
# SMS/SMPP, Infobip enforces its own server-side rate limit, so this is a
# safety ceiling against provider throttling as much as a throughput
# control. A recipient over budget this second goes back to 'queued' and
# retries a second later in the same company lane (Broadcasting::Lanes),
# same shape as Broadcasting::Sms::BroadcastSendJob's requeue.
module Broadcasting
  class RcsBroadcastJob < ApplicationJob
    queue_as :broadcasting

    def perform(recipient_id, user_uuid = nil)
      recipient = Broadcasting::RcsRecipient.find_by(id: recipient_id)
      return unless recipient
      return if %w[sent delivered read].include?(recipient.status)

      claimed = Broadcasting::RcsRecipient.where(id: recipient_id)
                                           .where.not(status: %w[sent delivered read sending])
                                           .update_all(status: "sending") # rubocop:disable Rails/SkipsModelValidations
      return unless claimed.positive?

      recipient.reload

      unless Broadcasting::CompanyRateLimiter.allow?(recipient.company_uuid, :rcs)
        requeue_rate_limited(recipient, user_uuid)
        return
      end

      campaign = recipient.rcs_message
      content = Broadcasting::Rcs::ContentBuilder.new(campaign, variables: recipient_variables(recipient)).call
      channel = rcs_channel(campaign)

      provider_message_id = channel.send_broadcast_content!(to: recipient.number, content: content)

      recipient.update!(status: "sent", sent_at: Time.current, capability: "rcs_capable", provider_message_id: provider_message_id)
      campaign.increment!(:rcs_sent_count)
      mirror_into_conversation(channel.inbox, recipient, content, provider_message_id, user_uuid)
      finalize_campaign(campaign)
    rescue StandardError => e
      handle_failure(recipient, e)
    end

    private

    # Mirrors Broadcasting::Sms::BroadcastSendJob#requeue_rate_limited --
    # back to 'queued' (not left 'sending') and re-enqueued a second later
    # in this same company's lane, so a company over its :rcs budget this
    # second doesn't lose its place or get skipped, just delayed.
    def requeue_rate_limited(recipient, user_uuid)
      Broadcasting::RcsRecipient.where(id: recipient.id, status: "sending").update_all(status: "queued", updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
      self.class.set(queue: Broadcasting::Lanes.queue_for(recipient.company_uuid), wait: 1.second).perform_later(recipient.id, user_uuid)
    end

    def recipient_variables(recipient)
      {
        first_name: recipient.first_name, last_name: recipient.last_name,
        company_name: recipient.company_name, email: recipient.email, phone: recipient.number,
      }
    end

    def rcs_channel(campaign)
      channel = campaign.inbox&.channel
      raise "No RCS Infobip channel configured for campaign #{campaign.id}" unless channel

      channel
    end

    def mirror_into_conversation(inbox, recipient, content, provider_message_id, user_uuid)
      return unless inbox

      conversation = InboundMessageBuilder.find_or_create_conversation!(
        inbox, contact_uuid: recipient.number, source_id: recipient.number,
        identifier_type: :phone, display_name: recipient.name
      )
      return if Message.exists?(conversation_id: conversation.id, source_id: provider_message_id)

      message = conversation.messages.create!(
        company_uuid: inbox.company_uuid,
        inbox_id: inbox.id,
        sender_type: user_uuid.present? ? "agent" : "system",
        sender_uuid: user_uuid,
        message_type: :outgoing,
        content: readable_content(content),
        source_id: provider_message_id,
      )
      conversation.update_last_activity!
      EventPublisher.message_created(message)

      # A DLR may have arrived from Infobip before this message was
      # created -- sync the recipient's already-known status onto it now.
      recipient.reload
      case recipient.status
      when "delivered" then message.update!(status: "delivered")
      when "read" then message.update!(status: "read")
      when "failed" then message.update!(status: "failed", external_error: recipient.error_message.presence || "Delivery failed")
      end
    rescue StandardError => e
      Rails.logger.warn("[Broadcasting::RcsBroadcastJob] mirror_into_conversation failed (non-fatal): #{e.message}")
    end

    def readable_content(content)
      case content[:type]&.upcase
      when "TEXT" then content[:text].to_s
      when "CARD" then content.dig(:content, :title) || content.dig(:content, :description) || "[Rich Card]"
      when "CAROUSEL" then content.dig(:contents, 0, :title) || "[Carousel]"
      else "[RCS Message]"
      end
    end

    def handle_failure(recipient, error)
      return unless recipient

      Rails.logger.error("[Broadcasting::RcsBroadcastJob] send failed for recipient=#{recipient.id}: #{error.message}")
      recipient.update!(status: "failed", error_message: error.message.to_s.truncate(500), failed_at: Time.current)
      campaign = recipient.rcs_message
      campaign.increment!(:failed_count)
      finalize_campaign(campaign)
    end

    # Settlement must never be able to flip an already-persisted send
    # outcome -- own rescue boundary rather than living inside #perform's,
    # same reasoning as the reference's RcsBroadcastWorker#finalize_campaign.
    def finalize_campaign(campaign)
      Broadcasting::Rcs::SettlementService.new(campaign: campaign).call
      # SettlementService only publishes once the campaign reaches a final
      # status -- push live progress on every send/failure too, same as the
      # reference's own finalize_campaign.
      campaign.reload
      EventPublisher.broadcasting_campaign_updated(campaign, channel: "rcs")
    rescue StandardError => e
      Rails.logger.error("[Broadcasting::RcsBroadcastJob] finalize_campaign failed for campaign=#{campaign.id} (send already applied, not blocking): #{e.message}")
    end
  end
end
