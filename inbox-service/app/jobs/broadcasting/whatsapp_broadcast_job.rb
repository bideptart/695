# Ported from Floatchat-web-app's
# app/workers/broadcasting/whatsapp_broadcast_worker.rb (Sidekiq::Worker there;
# ActiveJob here). Billing is handled entirely at campaign level (upfront
# charge in BulkSendService, bundled refund in SettlementService) — this job
# only sends and records the outcome, then lets settlement decide if the
# campaign is finished.
#
# Meta Cloud uses WhatsappCloudApiService; Twilio WhatsApp uses ContentSid
# via TwilioSmsService (same Messages API path as Floatchat-web-app's
# Twilio::SendOnTwilioService).
#
# The pending->sending claim is one atomic UPDATE, so Sidekiq retries or a
# duplicate enqueue can't message the same person twice.
#
# Paced against Broadcasting::CompanyRateLimiter's :whatsapp budget -- Meta
# Cloud API and Twilio both enforce their own server-side rate limits, and
# Meta specifically ties throughput to the sending number's quality/tier
# rating, so this is a safety ceiling against provider throttling/number
# restriction, not just a throughput lever. A recipient over budget this
# second goes back to 'pending' and retries a second later in the same
# company lane (Broadcasting::Lanes).
module Broadcasting
  class WhatsappBroadcastJob < ApplicationJob
    queue_as :broadcasting

    def perform(recipient_id)
      recipient = Broadcasting::WhatsappRecipient.find_by(id: recipient_id)
      return if recipient.nil? || %w[sent delivered read].include?(recipient.status)

      campaign = recipient.whatsapp_message

      # A cancel mid-flight: leave the row pending; settlement (run by the
      # cancel endpoint) marks it failed and refunds it.
      return if campaign.status_cancelled?

      claimed = Broadcasting::WhatsappRecipient.where(id: recipient.id, status: "pending")
                                               .update_all(status: "sending", updated_at: Time.current)
      return unless claimed.positive?

      recipient.reload

      unless Broadcasting::CompanyRateLimiter.allow?(recipient.company_uuid, :whatsapp)
        requeue_rate_limited(recipient)
        return
      end

      begin
        provider_id = send_message!(campaign, recipient)
        recipient.update!(status: "sent", sent_at: Time.current, provider_message_id: provider_id)
        campaign.increment!(:sent_count)
      rescue StandardError => e
        recipient.update!(status: "failed", failed_at: Time.current, error_message: e.message.truncate(500))
        campaign.increment!(:failed_count)
      end

      finalize(campaign)
    end

    private

    # Mirrors Broadcasting::Sms::BroadcastSendJob#requeue_rate_limited --
    # back to 'pending' (not left 'sending') and re-enqueued a second later
    # in this same company's lane.
    def requeue_rate_limited(recipient)
      Broadcasting::WhatsappRecipient.where(id: recipient.id, status: "sending").update_all(status: "pending", updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
      self.class.set(queue: Broadcasting::Lanes.queue_for(recipient.company_uuid), wait: 1.second).perform_later(recipient.id)
    end

    def send_message!(campaign, recipient)
      if campaign.twilio?
        send_twilio!(campaign, recipient)
      else
        send_meta!(campaign, recipient)
      end
    end

    def send_meta!(campaign, recipient)
      channel = campaign.channel_whatsapp
      service = WhatsappCloudApiService.new(channel: channel)

      if campaign.kind_template?
        service.send_broadcast_template!(
          to: recipient.number,
          template: campaign.whatsapp_message_template,
          variables: campaign.template_variables || {},
        )
      else
        service.send_broadcast_text!(to: recipient.number, text: campaign.body_text.to_s)
      end
    end

    def send_twilio!(campaign, recipient)
      channel = campaign.channel_twilio_sms
      service = TwilioSmsService.new(channel: channel)

      if campaign.kind_template?
        service.send_broadcast_template!(
          to: recipient.number,
          template: campaign.twilio_whatsapp_template,
          variables: campaign.template_variables || {},
        )
      else
        service.send_broadcast_text!(to: recipient.number, text: campaign.body_text.to_s)
      end
    end

    def finalize(campaign)
      Broadcasting::Whatsapp::SettlementService.new(campaign: campaign).call
    rescue StandardError => e
      Rails.logger.error("[Broadcasting::WhatsappBroadcastJob] settlement failed for campaign=#{campaign.id} (send already recorded): #{e.message}")
    end
  end
end
