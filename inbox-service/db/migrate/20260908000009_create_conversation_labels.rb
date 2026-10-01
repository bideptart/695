class CreateConversationLabels < ActiveRecord::Migration[7.1]
  def change
    create_table :conversation_labels do |t|
      t.bigint :conversation_id, null: false
      t.bigint :label_id, null: false
      t.timestamps
    end
    add_index :conversation_labels, %i[conversation_id label_id], unique: true
    add_foreign_key :conversation_labels, :conversations
    add_foreign_key :conversation_labels, :labels
  end
end
