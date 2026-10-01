# Trimmed from Floatchat-web-app's app/models/channel/instagram.rb.
# `account_id` -> `company_uuid`. Dropped: the `subscribe`/`unsubscribe`
# HTTParty calls on create/destroy (same reasoning as Channel::FacebookPage
# — a follow-up once real credentials exist) and
# `Instagram::RefreshOauthTokenService`'s automatic long-lived-token
# refresh (nothing refreshes `expires_at` yet in this scaffold).
class Channel::Instagram < ApplicationRecord
  self.table_name = "channel_instagram"

  # Phase 7, task #1 — Reauthorizable (see its header comment).
  include Reauthorizable

  encrypts :access_token

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true
  validates :instagram_id, presence: true, uniqueness: true
  validates :access_token, presence: true

  def name
    "Instagram"
  end

  def deliver_message!(message)
    InstagramMessengerService.new(channel: self).send_text!(message)
  end
end
