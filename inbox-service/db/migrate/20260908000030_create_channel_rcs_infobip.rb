# channel_rcs_infobip — the registered RCS brand/sender, matching
# Floatchat-web-app's own `channel_rcs_infobip` table exactly (`account_id`
# -> `company_uuid`; no `accounts` table here, so no FK). Squashed
# (never deployed, so no reason to keep the incremental history) from
# what used to be six separate migrations: the original create (which
# had different, since-renamed column names and NOT NULL credential
# columns), a pass relaxing those to optional (this app's own
# inbox-creation flow is name-only — sender_id/base_url/api_key are
# filled in later on the inbox's Settings page, not at creation time),
# the RCS Sender registration wizard's own fields (brand_name through
# setup_step/submitted_at), infobip_agent_id, webhook_registered_at, and
# finally the pass that renamed sender_id/infobip_base_url/infobip_api_key
# to sender_name/base_url/api_key and added reviewed_at/reviewed_by/
# infobip_rejection_reason to match the reference exactly.
#
# brand_name is NOT NULL (matching the reference) even though this app's
# creation flow doesn't collect it up front — Channel::RcsInfobip's own
# `default_brand_name` callback fills in a placeholder at creation time,
# overwritten by the real value on the RCS Sender wizard's Step 1.
class CreateChannelRcsInfobip < ActiveRecord::Migration[7.2]
  def change
    create_table :channel_rcs_infobip do |t|
      t.string :company_uuid, null: false
      t.string :sender_name
      t.string :display_name, limit: 40
      t.string :description, limit: 100
      t.string :base_url
      t.text :api_key
      t.string :status, null: false, default: "pending"
      t.string :infobip_sender_status
      t.string :rejection_reason
      t.string :brand_name, null: false
      t.string :hosting_region
      t.string :billing_category
      t.string :use_case
      t.string :brand_color, limit: 20
      t.string :logo_url, limit: 500
      t.string :banner_url, limit: 500
      t.string :phone_number, limit: 40
      t.string :phone_label, limit: 40
      t.string :email_address, limit: 255
      t.string :email_label, limit: 40
      t.string :website_url, limit: 500
      t.string :website_label, limit: 40
      t.string :privacy_policy_url, limit: 500
      t.string :terms_of_service_url, limit: 500
      t.integer :setup_step, null: false, default: 1
      t.datetime :submitted_at
      t.string :infobip_agent_id
      t.string :infobip_subscription_id, limit: 200
      t.datetime :webhook_registered_at
      t.datetime :reviewed_at
      t.bigint :reviewed_by
      t.text :infobip_rejection_reason
      t.timestamps
    end

    add_index :channel_rcs_infobip, :company_uuid
    add_index :channel_rcs_infobip, :setup_step
    add_index :channel_rcs_infobip, :status
    add_index :channel_rcs_infobip, %i[company_uuid sender_name], unique: true,
                                                                    where: "sender_name IS NOT NULL",
                                                                    name: "idx_channel_rcs_infobip_on_company_and_sender_name"
  end
end
