# Local, best-effort display name for a contact_inbox -- filled in at
# webhook time for channels contact-api can't create a real contact for
# (Facebook Messenger PSID / Instagram IGSID / Telegram chat id -- see
# ContactApiService's header comment for the hard "phone required"
# constraint). Nil for phone-keyed channels, where contact-api itself is
# the real source of truth for a name; Conversation#contact_display_name
# exposes this as a fallback the frontend only needs when its own
# contact-api lookup comes back empty (unwrapContact returning null).
class AddDisplayNameToContactInboxes < ActiveRecord::Migration[7.2]
  def change
    add_column :contact_inboxes, :display_name, :string
  end
end
