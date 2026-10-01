# Ported from Floatchat-web-app's app/models/broadcasting/whatsapp_campaign.rb.
# `account_id` -> `company_uuid`. Inbox indirection dropped: the campaign
# belongs to either Channel::Whatsapp (Meta Cloud) or Channel::TwilioSms
# (WhatsApp medium). Moderatable / Recurrable not ported (same call as
# other inbox-api broadcast ports).
#
# Status lifecycle (same machine as the source):
#   draft -> queued -> preparing -> sending -> sent | failed
#   draft -> scheduled -> queued (scheduler) -> ...
#   queued/scheduled/sending -> cancelled (user)
# `preparing` exists so a second concurrent send can't double-charge — the
# claim from `queued` is one atomic UPDATE ... WHERE status='queued'.
module Broadcasting
  class WhatsappCampaign < ApplicationRecord
    self.table_name = "bc_whatsapp_campaigns"

    belongs_to :channel_whatsapp, class_name: "Channel::Whatsapp", optional: true
    belongs_to :channel_twilio_sms, class_name: "Channel::TwilioSms", optional: true
    belongs_to :whatsapp_message_template, class_name: "Broadcasting::WhatsappMessageTemplate", optional: true
    belongs_to :twilio_whatsapp_template, class_name: "Broadcasting::TwilioWhatsappTemplate", optional: true
    has_many :recipients,
             class_name: "Broadcasting::WhatsappRecipient",
             foreign_key: :whatsapp_message_id,
             dependent: :delete_all,
             inverse_of: :whatsapp_message

    enum :kind, { text: "text", template: "template" }, prefix: true
    enum :status, {
      draft: "draft", queued: "queued", preparing: "preparing", sending: "sending",
      sent: "sent", failed: "failed", scheduled: "scheduled", cancelled: "cancelled",
      paused: "paused"
    }, prefix: true

    validates :company_uuid, presence: true
    validates :name, presence: true, length: { maximum: 200 }
    validates :body_text, presence: true, if: :kind_text?
    validate :exactly_one_channel
    validate :template_matches_channel, if: :kind_template?

    scope :pending_schedule, -> { where(status: "scheduled").where(scheduled_at: ..Time.current) }

    MAX_RECIPIENTS = 5_000

    def twilio?
      channel_twilio_sms_id.present?
    end

    def meta?
      channel_whatsapp_id.present?
    end

    def sendable?
      %w[draft queued scheduled].include?(status)
    end

    def cancellable?
      %w[queued preparing sending scheduled paused].include?(status)
    end

    def in_flight?
      %w[queued preparing sending].include?(status)
    end

    private

    def exactly_one_channel
      return if meta? ^ twilio?

      errors.add(:base, "exactly one of channel_whatsapp_id or channel_twilio_sms_id must be set")
    end

    def template_matches_channel
      if twilio?
        errors.add(:twilio_whatsapp_template_id, "can't be blank") if twilio_whatsapp_template_id.blank?
      elsif meta?
        errors.add(:whatsapp_message_template_id, "can't be blank") if whatsapp_message_template_id.blank?
      end
    end
  end
end
