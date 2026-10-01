class CreateInboxes < ActiveRecord::Migration[7.1]
  def change
    create_table :inboxes do |t|
      t.string :uuid, null: false
      t.string :company_uuid, null: false
      t.string :site_uuid
      t.string :name, null: false
      t.string :channel_type, null: false
      t.bigint :channel_id, null: false
      t.string :business_name
      t.string :email_address
      t.boolean :greeting_enabled, default: false, null: false
      t.string :greeting_message
      t.boolean :working_hours_enabled, default: false, null: false
      t.string :out_of_office_message
      t.boolean :csat_survey_enabled, default: false, null: false
      t.jsonb :csat_config, default: {}, null: false
      t.boolean :enable_auto_assignment, default: true, null: false
      t.jsonb :auto_assignment_config
      t.boolean :allow_messages_after_resolved, default: true, null: false
      t.boolean :lock_to_single_conversation, default: false, null: false
      t.string :timezone, default: "UTC", null: false
      t.string :sender_name_type, default: "friendly", null: false
      t.timestamps
    end
    add_index :inboxes, :uuid, unique: true
    add_index :inboxes, :company_uuid
    add_index :inboxes, %i[channel_id channel_type]
  end
end
