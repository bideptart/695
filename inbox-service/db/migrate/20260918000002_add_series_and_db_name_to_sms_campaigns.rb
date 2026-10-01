# series_id: links recurring SMS campaign occurrences (clone-on-dispatch).
# company_db_name: contact-api tenant DB for group expansion in background
# jobs where Current.db_name is unavailable.
#
# Idempotent: safe if columns/indexes already exist from an earlier local
# rename (e.g. 20260918120000 / 20260918122000) of this same change.
class AddSeriesAndDbNameToSmsCampaigns < ActiveRecord::Migration[7.1]
  def up
    add_column :sms_campaigns, :series_id, :bigint unless column_exists?(:sms_campaigns, :series_id)
    add_column :sms_campaigns, :company_db_name, :string unless column_exists?(:sms_campaigns, :company_db_name)

    unless index_exists?(:sms_campaigns, :series_id)
      add_index :sms_campaigns, :series_id
    end
    unless index_exists?(:sms_campaigns, %i[company_uuid company_db_name], name: "idx_sms_campaigns_company_db")
      add_index :sms_campaigns, %i[company_uuid company_db_name], name: "idx_sms_campaigns_company_db"
    end
  end

  def down
    remove_index :sms_campaigns, name: "idx_sms_campaigns_company_db" if index_exists?(:sms_campaigns, %i[company_uuid company_db_name], name: "idx_sms_campaigns_company_db")
    remove_index :sms_campaigns, :series_id if index_exists?(:sms_campaigns, :series_id)
    remove_column :sms_campaigns, :company_db_name if column_exists?(:sms_campaigns, :company_db_name)
    remove_column :sms_campaigns, :series_id if column_exists?(:sms_campaigns, :series_id)
  end
end
