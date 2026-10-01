# RCS Broadcasting feature — one-off/scheduled/recurring bulk RCS sends,
# ported from Floatchat-web-app's Broadcasting::RcsCampaign/RcsRecipient/
# ContactGroup/ContactGroupMember (see each model's own header comment for
# the field-by-field mapping). `account_id` -> `company_uuid` throughout,
# matching every other table in this app. Squashed (never deployed, so no
# reason to keep the incremental history) with the later pass that
# dropped `created_by_user_uuid` (no reference counterpart on either
# table — the reference has no "who created this" column here at all),
# made bc_contact_groups' name-uniqueness a plain index (the reference
# only enforces it at the model layer, not the DB), capped
# bc_contact_group_members.email at limit: 255 (same as every other
# email column in this app), defaulted bc_rcs_campaigns.suggestions to
# [] (matching rich_card/carousel_cards' sibling columns), and added
# bc_rcs_recipients.cost_cents/billing_decision back in (matching the
# reference exactly — still unused by any billing service in this build,
# no wallet subsystem here, same "column exists, subsystem doesn't"
# scope line channel_rcs_infobip's reviewed_at/reviewed_by draw too).
# Also squashed in (still not deployed, so still just an edit here, not a
# new migration) a later pass adding bc_rcs_recipients.first_name/
# last_name/email: personalization parity with Broadcasting::Sms/
# EmailCampaign — a broadcast recipient's {{first_name}}/{{last_name}}/
# {{email}} merge tags (Broadcasting::Rcs::VariableRenderer) need
# somewhere to read from. `name` (a single combined display field, kept
# as-is for RcsBroadcastJob#mirror_into_conversation's display_name)
# already existed; first_name/last_name split out separately so a merge
# tag doesn't have to guess where the first name ends, same shape
# Broadcasting::ContactGroupMember and EmailCampaigns::BulkSendService#
# recipient_variables already use. `email` is the one field neither this
# table nor the reference's own bc_rcs_recipients ever had, added at the
# user's explicit "contacts should support email too" direction.
class CreateBroadcastingRcsTables < ActiveRecord::Migration[7.2]
  def change
    create_table :bc_contact_groups do |t|
      t.string :company_uuid, null: false
      t.string :name, null: false, limit: 150
      t.text :description
      t.integer :contact_count, null: false, default: 0
      t.timestamps
    end
    add_index :bc_contact_groups, :company_uuid
    add_index :bc_contact_groups, %i[company_uuid name], name: "idx_bc_contact_groups_company_name"

    create_table :bc_contact_group_members do |t|
      t.string :company_uuid, null: false
      t.bigint :contact_group_id, null: false
      t.string :phone, limit: 30
      t.string :email, limit: 255
      t.string :first_name, limit: 100
      t.string :last_name, limit: 100
      t.string :company, limit: 200
      t.jsonb :variables, null: false, default: {}
      t.timestamps
    end
    add_index :bc_contact_group_members, :company_uuid
    add_index :bc_contact_group_members, :contact_group_id
    add_index :bc_contact_group_members, %i[contact_group_id phone]
    add_index :bc_contact_group_members, %i[contact_group_id email]
    add_foreign_key :bc_contact_group_members, :bc_contact_groups, column: :contact_group_id

    create_table :bc_rcs_campaigns do |t|
      t.string :company_uuid, null: false
      t.bigint :inbox_id, null: false
      t.bigint :contact_group_id
      t.string :name, null: false, limit: 200
      t.string :message_kind, null: false, default: "text", limit: 20
      t.text :body_text, null: false
      t.jsonb :rich_card
      t.jsonb :carousel_cards
      t.jsonb :suggestions, default: []
      t.text :recipients_raw
      t.boolean :sms_fallback_enabled, null: false, default: false
      t.string :status, null: false, default: "draft", limit: 20
      t.datetime :scheduled_at
      t.string :repeat_pattern, limit: 40
      t.string :repeat_timezone, limit: 64
      t.bigint :series_id
      t.datetime :started_at
      t.datetime :completed_at
      t.datetime :cancelled_at
      t.integer :total_count, null: false, default: 0
      t.integer :rcs_sent_count, null: false, default: 0
      t.integer :delivered_count, null: false, default: 0
      t.integer :read_count, null: false, default: 0
      t.integer :failed_count, null: false, default: 0
      t.integer :fallback_count, null: false, default: 0
      t.timestamps
    end
    add_index :bc_rcs_campaigns, :company_uuid
    add_index :bc_rcs_campaigns, %i[company_uuid status]
    add_index :bc_rcs_campaigns, :inbox_id
    add_index :bc_rcs_campaigns, :contact_group_id
    add_index :bc_rcs_campaigns, %i[scheduled_at status]
    add_index :bc_rcs_campaigns, :series_id
    add_foreign_key :bc_rcs_campaigns, :inboxes, column: :inbox_id
    add_foreign_key :bc_rcs_campaigns, :bc_contact_groups, column: :contact_group_id

    create_table :bc_rcs_recipients do |t|
      t.string :company_uuid, null: false
      t.bigint :rcs_message_id, null: false
      t.string :number, null: false, limit: 20
      t.string :name, limit: 100
      t.string :first_name, limit: 100
      t.string :last_name, limit: 100
      t.string :email, limit: 255
      t.string :status, null: false, default: "pending", limit: 20
      t.string :capability, null: false, default: "unknown", limit: 30
      t.string :provider_message_id, limit: 200
      t.datetime :sent_at
      t.datetime :delivered_at
      t.datetime :read_at
      t.datetime :failed_at
      t.string :error_message, limit: 500
      t.jsonb :button_events
      t.integer :cost_cents, null: false, default: 0
      t.string :billing_decision, limit: 20
      t.string :company_name, limit: 200
      t.timestamps
    end
    add_index :bc_rcs_recipients, :company_uuid
    add_index :bc_rcs_recipients, :rcs_message_id
    add_index :bc_rcs_recipients, %i[rcs_message_id status]
    add_index :bc_rcs_recipients, :provider_message_id
    add_index :bc_rcs_recipients, :billing_decision
    add_foreign_key :bc_rcs_recipients, :bc_rcs_campaigns, column: :rcs_message_id
  end
end
