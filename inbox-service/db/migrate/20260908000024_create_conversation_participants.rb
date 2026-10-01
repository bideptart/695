# Trimmed from Floatchat-web-app's `conversation_participants` join table.
# `user_id` -> `user_uuid` (plan §3a).
class CreateConversationParticipants < ActiveRecord::Migration[7.1]
  def change
    create_table :conversation_participants do |t|
      t.string :company_uuid, null: false
      t.bigint :conversation_id, null: false
      t.string :user_uuid, null: false
      t.timestamps
    end
    add_index :conversation_participants, %i[conversation_id user_uuid], unique: true, name: "idx_conversation_participants_on_conversation_and_user"
    add_index :conversation_participants, :user_uuid
    add_foreign_key :conversation_participants, :conversations
  end
end
