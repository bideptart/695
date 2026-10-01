# Trimmed from Floatchat-web-app's app/models/channel/facebook_page.rb.
# `account_id` -> `company_uuid`. Dropped: the `facebook-messenger` gem's
# `Facebook::Messenger::Subscriptions` calls Chatwoot makes on
# create/destroy to subscribe/unsubscribe the page from webhook events —
# inbox-api isn't on that gem (plan §2 keeps the Gemfile to Faraday for
# HTTP), so page subscription is a plain Graph API call that belongs in
# `FacebookMessengerService`, invoked explicitly once real credentials
# exist (placeholder-credentials scaffold, plan §8/§9) rather than as an
# automatic model callback.
class Channel::FacebookPage < ApplicationRecord
  self.table_name = "channel_facebook_pages"

  # Phase 7, task #1 — Reauthorizable (see its header comment).
  include Reauthorizable

  encrypts :page_access_token
  encrypts :user_access_token

  has_one :inbox, as: :channel, dependent: :destroy_async

  validates :company_uuid, presence: true
  validates :page_id, presence: true, uniqueness: { scope: :company_uuid }

  def name
    "Facebook"
  end

  def deliver_message!(message)
    FacebookMessengerService.new(channel: self).send_text!(message)
  end
end
