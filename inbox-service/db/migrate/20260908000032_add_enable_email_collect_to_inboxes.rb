# Backs `Message#send_email_collect_message!` (Web Widget only). Chatwoot
# doesn't need a column for this — it just checks `contact.email.blank?`
# on every incoming message — but that check is itself the thing this
# service can't do (no local Contact model, see Message model's header
# comment on the adaptation). Adding an explicit per-inbox on/off switch
# is the least-bad substitute: an inbox owner who doesn't want the
# "what's your email?" prompt firing on every widget conversation (since
# this build can't tell whether the contact already gave one) can turn it
# off outright. Defaults to true, matching Chatwoot's own
# `enable_email_collect` column default on `inboxes`.
class AddEnableEmailCollectToInboxes < ActiveRecord::Migration[7.1]
  def change
    add_column :inboxes, :enable_email_collect, :boolean, default: true, null: false
  end
end
