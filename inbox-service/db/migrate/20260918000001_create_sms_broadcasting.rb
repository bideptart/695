# SMS Broadcasting — DLT compliance, sender IDs, templates, campaigns,
# recipients. Ported from Floatchat-web-app's `bc_*` tables with MCM tenancy
# (`company_uuid` instead of Chatwoot `account_id`). Billing columns are kept
# nullable for a later pass; send goes through an SMPP gateway another
# developer owns, so no gateway FK is required yet. Contact groups stay in
# contact-api — campaigns only store an optional external group id + raw
# recipient list.
class CreateSmsBroadcasting < ActiveRecord::Migration[7.1]
  def change
    create_table :dlt_entities do |t|
      t.string :company_uuid, null: false
      t.string :entity_name, null: false, limit: 200
      t.string :entity_id, null: false, limit: 50
      t.string :entity_type, null: false, default: "Principal Entity", limit: 50
      t.string :status, null: false, default: "pending", limit: 20
      t.string :rejection_reason, limit: 500
      t.datetime :approved_at
      t.string :submitted_by_user_uuid
      t.string :reviewed_by_user_uuid
      t.timestamps
    end
    add_index :dlt_entities, :company_uuid
    add_index :dlt_entities, %i[company_uuid entity_id], unique: true, name: "idx_dlt_entities_company_entity_id"
    add_index :dlt_entities, %i[company_uuid status]

    create_table :sms_sender_ids do |t|
      t.string :company_uuid, null: false
      t.bigint :dlt_entity_id
      t.string :sender_id, null: false, limit: 20
      t.string :dlt_id, limit: 50
      t.string :header, limit: 30
      t.string :entity, limit: 200
      t.string :operator, limit: 50
      t.string :status, null: false, default: "pending", limit: 20
      t.string :rejection_reason, limit: 500
      t.datetime :approved_at
      t.string :submitted_by_user_uuid
      t.string :reviewed_by_user_uuid
      t.timestamps
    end
    add_index :sms_sender_ids, :company_uuid
    add_index :sms_sender_ids, %i[company_uuid sender_id], unique: true, name: "idx_sms_sender_ids_company_sender"
    add_index :sms_sender_ids, %i[company_uuid status]
    add_index :sms_sender_ids, :dlt_entity_id
    add_foreign_key :sms_sender_ids, :dlt_entities, column: :dlt_entity_id

    create_table :sms_templates do |t|
      t.string :company_uuid, null: false
      t.bigint :sms_sender_id_id
      t.string :name, null: false, limit: 200
      t.text :message, null: false
      t.string :dlt_template_id, limit: 100
      t.string :media_type, null: false, default: "text", limit: 20
      t.string :status, null: false, default: "pending", limit: 20
      t.string :rejection_reason, limit: 500
      t.datetime :approved_at
      t.string :submitted_by_user_uuid
      t.string :reviewed_by_user_uuid
      t.timestamps
    end
    add_index :sms_templates, :company_uuid
    add_index :sms_templates, %i[company_uuid status]
    add_index :sms_templates, :sms_sender_id_id
    add_foreign_key :sms_templates, :sms_sender_ids, column: :sms_sender_id_id

    create_table :sms_campaigns do |t|
      t.string :company_uuid, null: false
      t.string :campaign_type, null: false, default: "quick", limit: 20
      t.string :name, null: false, limit: 200
      t.bigint :sms_sender_id_id
      t.bigint :sms_template_id
      t.string :contact_group_id, limit: 100
      t.text :body, null: false
      t.text :recipients_raw
      t.string :route_type, null: false, default: "promotional", limit: 20
      t.string :encoding, null: false, default: "gsm7", limit: 10
      t.integer :sms_parts, null: false, default: 1
      t.boolean :filter_duplicates, null: false, default: true
      t.integer :total_recipients, null: false, default: 0
      t.integer :sent_count, null: false, default: 0
      t.integer :delivered_count, null: false, default: 0
      t.integer :failed_count, null: false, default: 0
      t.string :status, null: false, default: "draft", limit: 20
      t.datetime :scheduled_at
      t.string :repeat_pattern, limit: 40
      t.string :repeat_timezone, limit: 64
      t.datetime :started_at
      t.datetime :completed_at
      t.datetime :cancelled_at
      t.string :created_by_user_uuid
      t.timestamps
    end
    add_index :sms_campaigns, :company_uuid
    add_index :sms_campaigns, %i[company_uuid created_at]
    add_index :sms_campaigns, %i[company_uuid status]
    add_index :sms_campaigns, %i[company_uuid scheduled_at]
    add_index :sms_campaigns, :sms_sender_id_id
    add_index :sms_campaigns, :sms_template_id
    add_foreign_key :sms_campaigns, :sms_sender_ids, column: :sms_sender_id_id
    add_foreign_key :sms_campaigns, :sms_templates, column: :sms_template_id

    create_table :sms_recipients do |t|
      t.string :company_uuid, null: false
      t.bigint :sms_campaign_id, null: false
      t.string :phone, null: false, limit: 30
      t.string :rendered_body, limit: 4096
      t.integer :sms_parts, null: false, default: 1
      t.string :status, null: false, default: "pending", limit: 20
      t.string :provider_message_id, limit: 200
      t.string :error_message, limit: 500
      t.datetime :sent_at
      t.datetime :delivered_at
      t.datetime :failed_at
      t.timestamps
    end
    add_index :sms_recipients, :company_uuid
    add_index :sms_recipients, :sms_campaign_id
    add_index :sms_recipients, %i[sms_campaign_id status]
    add_index :sms_recipients, :provider_message_id
    add_foreign_key :sms_recipients, :sms_campaigns, column: :sms_campaign_id
  end
end
