# Brings Cascade campaigns' recipient handling in line with RCS/SMS/Email,
# which all already support picking recipients ad-hoc (CRM contacts/lead-
# groups/CSV, flattened into `recipients_raw`) instead of requiring a
# pre-saved Broadcasting::ContactGroup — see
# Broadcasting::Rcs::BulkSendService#recipient_profiles for the pattern
# Broadcasting::Cascade::ExecutionService now mirrors. `contact_group_id`
# stays supported (still mergeable with `recipients_raw`, same as RCS) but
# is no longer required.
class AddRecipientsRawToCascadeCampaigns < ActiveRecord::Migration[7.2]
  def change
    add_column :bc_cascade_campaigns, :recipients_raw, :text
    change_column_null :bc_cascade_campaigns, :contact_group_id, true
  end
end
