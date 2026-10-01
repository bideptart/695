# Trimmed from Floatchat-web-app's app/models/contact_inbox.rb.
# `contact_id` -> `contact_uuid`: inbox-api doesn't own Contacts —
# contact-api does (plan §3) — so this is a plain uuid column, not a
# `belongs_to :contact` into a local table. Twilio/WhatsApp source_id
# format validation dropped here since those channel types aren't in
# Phase 1 (plan §8); add back when channel_whatsapp/channel_twilio_sms
# ship.
class ContactInbox < ApplicationRecord
  self.table_name = "contact_inboxes"

  belongs_to :inbox

  validates :inbox_id, presence: true
  validates :contact_uuid, presence: true
  validates :source_id, presence: true, uniqueness: { scope: :inbox_id }

  has_many :conversations, dependent: :destroy_async

  def current_conversation
    conversations.order(created_at: :desc).first
  end
end
