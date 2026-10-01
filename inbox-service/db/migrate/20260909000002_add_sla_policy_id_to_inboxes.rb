# Inbox-level default SLA policy: a new conversation created on an inbox
# with this set inherits it (Conversation#set_default_sla_policy_from_inbox)
# when the caller doesn't specify one explicitly on create -- matching
# Chatwoot's real behavior (a Conversation's sla_policy_id defaults from
# its inbox's own default when unset). Nullable/optional: an inbox with
# no default SLA policy behaves exactly as it did before this feature
# existed, and a conversation can still be given an sla_policy_id
# explicitly regardless of its inbox's default (PATCH
# /api/conversations/:id/sla_policy).
class AddSlaPolicyIdToInboxes < ActiveRecord::Migration[7.1]
  def change
    add_column :inboxes, :sla_policy_id, :bigint
    add_index :inboxes, :sla_policy_id
    add_foreign_key :inboxes, :sla_policies
  end
end
