# Chatwoot's mute isn't really a per-conversation flag — Conversation#mute!
# marks the *Contact* as blocked (contact.update(blocked: true)), which
# also happens to suppress that contact's other conversations and blocks
# them from starting new ones. Contact/blocking is owned by contact-api,
# not this service (plan §3a), and inbox-api has no way to write to it
# here, so gap-audit §2's mute item is adapted to a local, per-conversation
# `muted_at` flag instead of the real contact-wide block. Documented
# behavioral difference: unmuting one muted conversation here does NOT
# imply anything about a contact's other conversations, unlike Chatwoot's
# contact-level block. See Conversation#mute!/#unmute!/#muted?.
class AddMutedAtToConversations < ActiveRecord::Migration[7.1]
  def change
    add_column :conversations, :muted_at, :datetime
  end
end
