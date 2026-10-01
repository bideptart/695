# New table -- see SlaSession's header comment. One row per
# conversation-with-an-sla-policy; the unique index on conversation_id
# enforces "at most one session per conversation" at the DB level.
class CreateSlaSessions < ActiveRecord::Migration[7.1]
  def change
    create_table :sla_sessions do |t|
      t.string :company_uuid, null: false
      t.bigint :conversation_id, null: false
      t.bigint :sla_policy_id, null: false
      t.string :session_status, default: "active", null: false
      t.timestamps
    end
    add_index :sla_sessions, :conversation_id, unique: true
    add_index :sla_sessions, :sla_policy_id
    add_index :sla_sessions, :company_uuid
    add_foreign_key :sla_sessions, :conversations
    add_foreign_key :sla_sessions, :sla_policies
  end
end
