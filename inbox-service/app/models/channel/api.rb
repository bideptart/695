# Trimmed from Floatchat-web-app's app/models/channel/api.rb.
# `account_id` -> `company_uuid`. Chatwoot's `has_secure_token` (Rails
# built-in, no external dependency) is kept as-is for identifier/hmac_token
# generation.
class Channel::Api < ApplicationRecord
  self.table_name = "channel_api"

  has_secure_token :identifier
  has_secure_token :hmac_token

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true

  def name
    "API"
  end
end
