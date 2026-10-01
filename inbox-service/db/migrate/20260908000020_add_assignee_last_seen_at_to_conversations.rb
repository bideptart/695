# `assignee_last_seen_at` — the assignee-specific read marker Chatwoot's
# `update_last_seen`/`unread` actions maintain separately from
# `agent_last_seen_at` (any agent viewing) — see plan's "exact
# functionality" pass, read/unread tracking.
class AddAssigneeLastSeenAtToConversations < ActiveRecord::Migration[7.1]
  def change
    add_column :conversations, :assignee_last_seen_at, :datetime
  end
end
