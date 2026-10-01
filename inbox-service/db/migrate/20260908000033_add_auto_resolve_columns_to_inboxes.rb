# Backs `lib/tasks/auto_resolve.rake`. Chatwoot keeps `auto_resolve_duration`
# at the *Account* level (`accounts.auto_resolve_duration`, in days) since
# every inbox in a Chatwoot account shares one account-wide sweep. This
# service has no local Account model (plan §3a — company/account-level
# concerns live in default-api, not here), so the substitution is
# per-Inbox instead of per-account: `auto_resolve_after` (integer
# minutes, matching this build's existing minute-granularity working-hours
# columns rather than Chatwoot's day-granularity duration — nullable,
# nil/blank means auto-resolve is off for that inbox) plus two optional
# extras Chatwoot's real `Conversations::ResolutionJob` also supports:
# `auto_resolve_message` (sent as a template message before resolving,
# blank = don't send one) and `auto_resolve_label_id` (attached to the
# conversation before resolving, blank = don't attach one) — an FK into
# this service's own `labels` table.
class AddAutoResolveColumnsToInboxes < ActiveRecord::Migration[7.1]
  def change
    add_column :inboxes, :auto_resolve_after, :integer
    add_column :inboxes, :auto_resolve_message, :text
    add_column :inboxes, :auto_resolve_label_id, :bigint
    add_index :inboxes, :auto_resolve_label_id
    add_foreign_key :inboxes, :labels, column: :auto_resolve_label_id
  end
end
