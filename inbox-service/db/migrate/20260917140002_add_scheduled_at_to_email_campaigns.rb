# Scheduled sends for Broadcasting > Email, the one piece of
# Floatchat-web-app's bc_email_campaigns schedule support this build needs
# (scheduled_at only — repeat_pattern/repeat_timezone/series_id stay out,
# they belong to the recurring-series feature, not one-off scheduling).
#
# The composite index is what lib/tasks/email_campaigns.rake's due-campaign
# sweep reads, mirroring Chatwoot's index_bc_email_campaigns_on_scheduled_at_and_status.
class AddScheduledAtToEmailCampaigns < ActiveRecord::Migration[7.2]
  def change
    add_column :email_campaigns, :scheduled_at, :datetime
    add_index :email_campaigns, %i[status scheduled_at]
  end
end
