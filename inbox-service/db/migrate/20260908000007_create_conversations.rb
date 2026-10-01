class CreateConversations < ActiveRecord::Migration[7.1]
  def change
    create_table :conversations do |t|
      t.string :uuid, null: false
      t.string :company_uuid, null: false
      t.bigint :inbox_id, null: false
      t.bigint :contact_inbox_id
      t.string :contact_uuid
      t.string :assignee_uuid
      t.bigint :team_id       # inert — Teams not in scope, plan §3
      t.bigint :campaign_id   # inert — Campaigns not in scope, plan §3
      t.bigint :sla_policy_id # inert — SLA not in scope, plan §3
      t.integer :display_id, null: false
      t.integer :status, default: 0, null: false
      t.string :priority
      t.string :identifier
      t.jsonb :additional_attributes, default: {}
      t.jsonb :custom_attributes, default: {}
      t.text :cached_label_list
      t.datetime :last_activity_at, null: false
      t.datetime :first_reply_created_at
      t.datetime :waiting_since
      t.datetime :snoozed_until
      t.datetime :agent_last_seen_at
      t.datetime :contact_last_seen_at
      t.timestamps
    end
    add_index :conversations, :uuid, unique: true
    add_index :conversations, %i[company_uuid display_id], unique: true
    add_index :conversations, :inbox_id
    add_index :conversations, :contact_inbox_id
    add_index :conversations, :contact_uuid
    add_index :conversations, %i[company_uuid inbox_id status assignee_uuid], name: "idx_conversations_company_inbox_status_assignee"
    add_foreign_key :conversations, :inboxes
    add_foreign_key :conversations, :contact_inboxes
  end
end
