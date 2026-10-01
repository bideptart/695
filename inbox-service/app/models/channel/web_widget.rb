# Trimmed from Floatchat-web-app's app/models/channel/web_widget.rb.
# `account_id` -> `company_uuid`. `FlagShihTzu`-based feature_flags
# bitfield replaced with a plain jsonb column (see feature_flags note
# below) to avoid pulling in that gem for one field.
class Channel::WebWidget < ApplicationRecord
  self.table_name = "channel_web_widgets"

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true
  validates :website_token, uniqueness: true
  validates :hmac_token, uniqueness: true

  before_validation :ensure_website_token
  before_validation :ensure_hmac_token

  def name
    "Website"
  end

  private

  def ensure_website_token
    self.website_token ||= SecureRandom.hex(16)
  end

  def ensure_hmac_token
    self.hmac_token ||= SecureRandom.hex(16)
  end
end
