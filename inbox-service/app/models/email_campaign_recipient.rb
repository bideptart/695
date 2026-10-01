# Per-recipient row for an EmailCampaign. Thin port of
# Broadcasting::EmailRecipient (bc_email_recipients).
class EmailCampaignRecipient < ApplicationRecord
  self.table_name = "email_campaign_recipients"

  STATUSES = {
    pending: "pending",
    sending: "sending",
    sent: "sent",
    rejected: "rejected",
  }.freeze
  enum status: STATUSES, _prefix: true

  belongs_to :email_campaign, inverse_of: :recipients

  validates :company_uuid, presence: true
  validates :email, presence: true, format: { with: URI::MailTo::EMAIL_REGEXP }

  before_create :generate_unsubscribe_token

  private

  def generate_unsubscribe_token
    self.unsubscribe_token ||= SecureRandom.urlsafe_base64(48)
  end
end
