class CreateChannelWebWidgets < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_web_widgets do |t|
      t.string :company_uuid, null: false
      t.string :website_url
      t.string :widget_color, default: "#1f93ff"
      t.string :welcome_title
      t.string :welcome_tagline
      t.string :website_token
      t.string :hmac_token
      t.boolean :hmac_mandatory, default: false
      t.boolean :pre_chat_form_enabled, default: false
      t.jsonb :pre_chat_form_options, default: {}
      t.string :reply_time, default: "in_a_few_minutes"
      t.boolean :continuity_via_email, default: true, null: false
      t.text :allowed_domains, default: ""
      t.jsonb :feature_flags, default: {}
      t.timestamps
    end
    add_index :channel_web_widgets, :website_token, unique: true
    add_index :channel_web_widgets, :hmac_token, unique: true
    add_index :channel_web_widgets, :company_uuid
  end
end
