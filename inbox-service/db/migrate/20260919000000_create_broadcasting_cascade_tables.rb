# Cascade Broadcasting — a campaign that tries an ordered list of channels
# ("stacks", e.g. rcs -> sms) per recipient, falling back to the next stack
# on failure/timeout until delivered or the chain is exhausted. Ported from
# Floatchat-web-app's db/migrate/20260610000013_create_broadcasting_cascade_campaigns.rb
# (+ 20260703120000_add_unique_index_to_bc_cascade_attempts.rb, folded in
# here since this is a fresh table). `account_id` -> `company_uuid`,
# matching every other bc_* table in this app.
#
# Trimmed vs. the reference (heavy-infra-out-of-scope, same call as every
# other broadcast port in this app): no cost/billing columns
# (estimated_min_cost/estimated_max_cost/actual_cost/cost_amount) — no
# wallet/billing subsystem here.
#
# New column not in the reference: bc_cascade_attempts.inbox_id (nullable).
# The reference never needed it (correlates DLRs purely by
# provider_message_id in a single-account monolith). Here, Twilio's status
# webhook (Api::WebhooksController#twilio_status) needs to resolve which
# channel actually sent a given attempt in order to verify the request
# signature, and does so today via `message.inbox.channel` — but a cascade
# attempt has no Message row (unlike Broadcasting::RcsBroadcastJob's
# best-effort conversation mirror). Storing the sending inbox on the
# attempt itself lets that lookup happen without one.
class CreateBroadcastingCascadeTables < ActiveRecord::Migration[7.1]
  def change
    create_table :bc_cascade_campaigns do |t|
      t.string :company_uuid, null: false
      t.bigint :contact_group_id, null: false
      t.string :name, null: false, limit: 150
      # draft, running, completed, failed, cancelled, scheduled, paused
      t.string :status, null: false, default: "draft", limit: 20
      t.integer :total_recipients, null: false, default: 0
      t.integer :recipients_delivered, null: false, default: 0
      t.integer :recipients_exhausted, null: false, default: 0
      t.integer :recipients_in_progress, null: false, default: 0
      t.integer :recipients_cancelled, null: false, default: 0
      t.datetime :scheduled_at
      t.datetime :started_at
      t.datetime :completed_at
      t.datetime :cancelled_at
      t.string :created_by_user_uuid
      t.timestamps
    end
    add_index :bc_cascade_campaigns, :company_uuid
    add_index :bc_cascade_campaigns, %i[company_uuid status]
    add_index :bc_cascade_campaigns, %i[company_uuid created_at]
    add_index :bc_cascade_campaigns, %i[scheduled_at status]
    add_foreign_key :bc_cascade_campaigns, :bc_contact_groups, column: :contact_group_id

    create_table :bc_cascade_stacks do |t|
      t.bigint :campaign_id, null: false
      t.integer :position, null: false
      # sms, whatsapp, rcs, email
      t.string :channel, null: false, limit: 20
      t.jsonb :config, null: false, default: {}
      t.jsonb :fallback_on_statuses, null: false, default: ["failed"]
      t.integer :timeout_minutes, null: false, default: 15
      t.timestamps
    end
    add_index :bc_cascade_stacks, :campaign_id
    add_index :bc_cascade_stacks, %i[campaign_id position], unique: true
    add_foreign_key :bc_cascade_stacks, :bc_cascade_campaigns, column: :campaign_id

    create_table :bc_cascade_recipients do |t|
      t.string :company_uuid, null: false
      t.bigint :campaign_id, null: false
      t.string :contact_name, limit: 200
      t.string :contact_number, limit: 20
      t.string :contact_email, limit: 255
      # queued, in_progress, delivered, exhausted, cancelled
      t.string :status, null: false, default: "queued", limit: 20
      t.integer :current_stack_position, null: false, default: 0
      t.integer :delivered_on_stack_position
      t.datetime :finished_at
      t.timestamps
    end
    add_index :bc_cascade_recipients, :campaign_id
    add_index :bc_cascade_recipients, %i[campaign_id status]
    add_index :bc_cascade_recipients, :company_uuid
    add_foreign_key :bc_cascade_recipients, :bc_cascade_campaigns, column: :campaign_id

    create_table :bc_cascade_attempts do |t|
      t.string :company_uuid, null: false
      t.bigint :recipient_id, null: false
      t.bigint :stack_id, null: false
      t.bigint :campaign_id, null: false
      t.bigint :inbox_id
      t.string :channel, null: false, limit: 20
      # sent, delivered, failed, timed_out, error, cancelled
      t.string :status, null: false, default: "sent", limit: 20
      t.text :status_reason
      t.string :provider_message_id, limit: 200
      t.datetime :sent_at, null: false
      t.datetime :evaluate_at, null: false
      t.datetime :final_status_at
      t.timestamps
    end
    add_index :bc_cascade_attempts, :recipient_id
    add_index :bc_cascade_attempts, :campaign_id
    add_index :bc_cascade_attempts, %i[evaluate_at status]
    add_index :bc_cascade_attempts, :provider_message_id
    add_index :bc_cascade_attempts, %i[company_uuid sent_at]
    add_index :bc_cascade_attempts, %i[recipient_id stack_id], unique: true
    add_foreign_key :bc_cascade_attempts, :bc_cascade_recipients, column: :recipient_id
    add_foreign_key :bc_cascade_attempts, :bc_cascade_stacks, column: :stack_id
    add_foreign_key :bc_cascade_attempts, :bc_cascade_campaigns, column: :campaign_id
    add_foreign_key :bc_cascade_attempts, :inboxes, column: :inbox_id
  end
end
