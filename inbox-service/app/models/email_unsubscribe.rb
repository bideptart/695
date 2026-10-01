# Suppression list for email broadcasts. Thin port of
# Broadcasting::EmailUnsubscribe (bc_email_unsubscribes).
class EmailUnsubscribe < ApplicationRecord
  self.table_name = "email_unsubscribes"

  validates :company_uuid, presence: true
  validates :email, presence: true, format: { with: URI::MailTo::EMAIL_REGEXP }
  validates :email, uniqueness: { scope: :company_uuid }

  def self.suppressed?(company_uuid, email)
    where(company_uuid: company_uuid).where("LOWER(email) = ?", email.to_s.downcase.strip).exists?
  end

  def self.suppress!(company_uuid, email, source: "user_link", reason: nil)
    record = find_or_initialize_by(company_uuid: company_uuid, email: email.to_s.downcase.strip)
    record.source = source
    record.reason = reason if reason.present?
    record.save!
    record
  end
end
