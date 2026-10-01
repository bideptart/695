# Trimmed from Floatchat-web-app's `channel_facebook_pages` table.
# `account_id` -> `company_uuid`. `page_access_token`/`user_access_token`
# are Tier 2 (plan §6a): encrypted at rest.
class CreateChannelFacebookPages < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_facebook_pages do |t|
      t.string :company_uuid, null: false
      t.string :page_id, null: false
      t.string :instagram_id
      t.text :page_access_token
      t.text :user_access_token
      t.timestamps
    end
    add_index :channel_facebook_pages, %i[company_uuid page_id], unique: true, name: "idx_channel_fb_pages_company_page"
    add_index :channel_facebook_pages, :page_id
  end
end
