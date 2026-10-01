# Trimmed from Floatchat-web-app's `channel_instagram` table. `account_id`
# -> `company_uuid`. `access_token` is Tier 2 (plan §6a): encrypted at
# rest. Chatwoot's `Instagram::RefreshOauthTokenService` (auto-refreshing
# a long-lived token before `expires_at`) isn't ported — `expires_at` is
# kept on the schema so that refresh logic has somewhere to write to once
# it's built, but nothing refreshes it yet in this scaffold.
class CreateChannelInstagram < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_instagram do |t|
      t.string :company_uuid, null: false
      t.string :instagram_id, null: false
      t.text :access_token
      t.datetime :expires_at
      t.timestamps
    end
    add_index :channel_instagram, :instagram_id, unique: true
    add_index :channel_instagram, :company_uuid
  end
end
