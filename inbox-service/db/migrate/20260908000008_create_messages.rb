class CreateMessages < ActiveRecord::Migration[7.1]
  def change
    create_table :messages do |t|
      t.string :company_uuid, null: false
      t.bigint :inbox_id, null: false
      t.bigint :conversation_id, null: false
      t.string :sender_type
      t.string :sender_uuid
      t.integer :message_type, null: false
      t.string :content_type, default: "text"
      t.text :content
      t.jsonb :content_attributes, default: {}
      t.boolean :private, default: false, null: false
      t.string :status, default: "sent"
      t.text :source_id
      t.jsonb :external_source_ids, default: {}
      t.jsonb :additional_attributes, default: {}
      t.timestamps
    end
    add_index :messages, :conversation_id
    add_index :messages, %i[company_uuid inbox_id]
    add_index :messages, %i[company_uuid created_at message_type], name: "idx_messages_company_created_type"
    add_index :messages, %i[inbox_id source_id], unique: true
    add_index :messages, :content, using: :gin, opclass: :gin_trgm_ops, name: "idx_messages_content_trgm"
    add_foreign_key :messages, :inboxes
    add_foreign_key :messages, :conversations
  end
end
