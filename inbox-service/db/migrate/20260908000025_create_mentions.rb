# Trimmed from Floatchat-web-app's `mentions` table. `user_id` ->
# `user_uuid` (plan §3a).
class CreateMentions < ActiveRecord::Migration[7.1]
  def change
    create_table :mentions do |t|
      t.string :company_uuid, null: false
      t.bigint :conversation_id, null: false
      t.string :user_uuid, null: false
      t.datetime :mentioned_at, null: false
      t.timestamps
    end
    add_index :mentions, %i[conversation_id user_uuid], unique: true, name: "idx_mentions_on_conversation_and_user"
    add_index :mentions, :user_uuid
    add_foreign_key :mentions, :conversations
  end
end
