# Ported from Floatchat-web-app's app/models/broadcasting/cascade_stack.rb.
# One ordered step (a channel + its config) in a cascade campaign's
# fallback chain. `config` shape per channel (read by
# Broadcasting::Cascade::Dispatcher, written by the builder UI):
#   sms:      { sms_sender_id_id, dlt_template_id?, body }
#   whatsapp: { provider: "meta"|"twilio", channel_whatsapp_id? |
#               channel_twilio_sms_id?, kind: "text"|"template",
#               body_text?, template_id?, template_variables? }
#   rcs:      { inbox_id, template_id?, body_text? }
#   email:    { inbox_id, from_name, from_email, reply_to?, subject, body_html }
module Broadcasting
  class CascadeStack < ApplicationRecord
    self.table_name = "bc_cascade_stacks"

    belongs_to :campaign, class_name: "Broadcasting::CascadeCampaign"
    has_many :attempts, class_name: "Broadcasting::CascadeAttempt", foreign_key: :stack_id, dependent: :destroy

    VALID_CHANNELS = %w[sms whatsapp rcs email].freeze

    validates :position, presence: true, numericality: { only_integer: true, greater_than: 0 }
    validates :channel, presence: true, inclusion: { in: VALID_CHANNELS }
    validates :timeout_minutes, numericality: { only_integer: true, greater_than: 0 }
    validates :position, uniqueness: { scope: :campaign_id }

    before_validation :ensure_defaults

    private

    def ensure_defaults
      self.timeout_minutes ||= 15
      self.fallback_on_statuses = ["failed", "timed_out", "error"] if fallback_on_statuses.blank?
    end
  end
end
