# WhatsApp broadcast campaigns — ported from Floatchat-web-app's
# bc_whatsapp_campaigns (Broadcasting::WhatsappCampaign), adapted to this
# service's tenancy model: `company_uuid` string instead of account_id,
# `channel_whatsapp_id` FK instead of inbox_id (the campaign sends from one
# connected WhatsApp number, and here the channel row *is* that number).
#
# Money columns are decimals of the platform's wallet currency, not cents —
# matching default-api's `companies.credits` scale, since the upfront charge
# and the bundled refund settle against that wallet over the internal API
# (see BroadcastBillingService). cost_per_message = 0 means the campaign
# sends free — deliberate, so a dev box with no rate configured still
# exercises the pipeline.
class CreateWhatsappCampaigns < ActiveRecord::Migration[7.1]
  def change
    create_table :whatsapp_campaigns do |t|
      t.string :company_uuid, null: false
      t.bigint :channel_whatsapp_id, null: false
      t.string :name, null: false, limit: 200
      t.string :kind, null: false, default: "text", limit: 20
      t.bigint :whatsapp_message_template_id
      t.text :body_text
      t.jsonb :template_variables, null: false, default: {}
      t.jsonb :manual_numbers, null: false, default: []
      t.string :status, null: false, default: "draft", limit: 20
      t.datetime :scheduled_at
      t.datetime :started_at
      t.datetime :completed_at
      t.datetime :cancelled_at
      t.integer :total_recipients, null: false, default: 0
      t.integer :sent_count, null: false, default: 0
      t.integer :failed_count, null: false, default: 0
      t.decimal :cost_per_message, precision: 10, scale: 4, null: false, default: 0
      t.decimal :total_cost, precision: 20, scale: 4, null: false, default: 0
      t.string :error_message, limit: 500
      t.string :created_by_user_uuid
      t.timestamps
    end
    add_index :whatsapp_campaigns, :company_uuid
    add_index :whatsapp_campaigns, %i[company_uuid status]
    add_index :whatsapp_campaigns, %i[scheduled_at status]
    add_foreign_key :whatsapp_campaigns, :channel_whatsapp, column: :channel_whatsapp_id
  end
end
