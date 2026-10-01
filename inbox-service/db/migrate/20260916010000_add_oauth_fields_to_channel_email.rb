# Adds OAuth token storage to Channel::Email for the Google/Microsoft
# "sign in with Google/Microsoft" email-connect flow (mirrors
# Floatchat-web-app's own channel_email columns for the same purpose —
# see that app's squashed init_schema.rb). Kept as separate dedicated
# columns rather than folded into the existing `provider_config` jsonb
# column: `imap_password`/`smtp_password` are already encrypted as
# plain string columns (see Channel::Email's own `encrypts` calls) and
# ActiveRecord::Encryption's jsonb support is unverified in this app
# (no working Ruby/bundler in the environment this was built in — see
# README's Verification status section), so this follows the proven
# pattern instead of risking a jsonb+encryption edge case for a secret
# this sensitive (a mailbox-scoped OAuth refresh token).
#
# `reauthorization_required` mirrors Channel::FacebookPage/
# Channel::Instagram/Channel::Whatsapp/Channel::Telegram's own column of
# the same name (see app/models/concerns/reauthorizable.rb) — Channel::Email
# now mixes in that same concern so an invalidated Google/Microsoft
# token surfaces the same way those channels' do.
class AddOauthFieldsToChannelEmail < ActiveRecord::Migration[7.1]
  def change
    add_column :channel_email, :oauth_access_token, :string
    add_column :channel_email, :oauth_refresh_token, :string
    add_column :channel_email, :oauth_token_expires_at, :datetime
    add_column :channel_email, :reauthorization_required, :boolean, default: false, null: false
  end
end
