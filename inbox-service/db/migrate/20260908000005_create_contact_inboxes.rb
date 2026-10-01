class CreateContactInboxes < ActiveRecord::Migration[7.1]
  def change
    create_table :contact_inboxes do |t|
      t.string :contact_uuid, null: false
      t.bigint :inbox_id, null: false
      t.text :source_id, null: false
      t.string :pubsub_token
      t.boolean :hmac_verified, default: false
      t.timestamps
    end
    add_index :contact_inboxes, :contact_uuid
    add_index :contact_inboxes, :inbox_id
    add_index :contact_inboxes, %i[inbox_id source_id], unique: true
    add_index :contact_inboxes, :pubsub_token, unique: true
    add_foreign_key :contact_inboxes, :inboxes
  end
end
