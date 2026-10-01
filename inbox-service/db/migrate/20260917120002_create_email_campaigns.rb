# Thin v1 of Floatchat-web-app's bc_email_* broadcasting tables
# (create_broadcasting_email_campaigns / recipients / unsubscribes).
# company_uuid replaces account_id; inbox_id is required (inbox-first
# SMTP path — no bc_email_senders / domain-verify in this pass). No
# moderation or billing columns yet.
class CreateEmailCampaigns < ActiveRecord::Migration[7.2]
  def change
    create_table :email_campaigns do |t|
      t.string :company_uuid, null: false
      t.bigint :inbox_id, null: false
      t.string :name, null: false, limit: 200
      t.string :from_name, null: false, limit: 100
      t.string :from_email, null: false, limit: 255
      t.string :reply_to, limit: 255
      t.string :subject, null: false, limit: 998
      t.text :body_html, null: false
      t.text :body_text
      t.text :recipients_raw
      t.integer :total_recipients, null: false, default: 0
      t.integer :sent_count, null: false, default: 0
      t.integer :failed_count, null: false, default: 0
      # draft, queued, preparing, sending, sent, failed, cancelled
      t.string :status, null: false, default: "draft", limit: 20
      t.datetime :started_at
      t.datetime :completed_at
      t.datetime :cancelled_at
      t.string :created_by_user_uuid
      t.timestamps
    end

    add_index :email_campaigns, :company_uuid
    add_index :email_campaigns, %i[company_uuid status]
    add_index :email_campaigns, :inbox_id
    add_foreign_key :email_campaigns, :inboxes

    create_table :email_campaign_recipients do |t|
      t.string :company_uuid, null: false
      t.bigint :email_campaign_id, null: false
      t.string :email, null: false, limit: 255
      t.string :name, limit: 100
      t.jsonb :variables, default: {}, null: false
      t.string :unsubscribe_token, limit: 64
      # pending, sending, sent, rejected
      t.string :status, null: false, default: "pending", limit: 30
      t.text :bounce_reason
      t.datetime :sent_at
      t.datetime :unsubscribed_at
      t.timestamps
    end

    add_index :email_campaign_recipients, :email_campaign_id
    add_index :email_campaign_recipients, %i[email_campaign_id status]
    add_index :email_campaign_recipients, :company_uuid
    add_index :email_campaign_recipients, :email
    add_index :email_campaign_recipients, :unsubscribe_token, unique: true
    add_foreign_key :email_campaign_recipients, :email_campaigns

    create_table :email_unsubscribes do |t|
      t.string :company_uuid, null: false
      t.string :email, null: false, limit: 255
      # user_link, list_unsubscribe, manual
      t.string :source, null: false, default: "user_link", limit: 30
      t.text :reason
      t.timestamps
    end

    add_index :email_unsubscribes, %i[company_uuid email], unique: true
    add_index :email_unsubscribes, :email
  end
end
