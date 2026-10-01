# Email channel inboxes are treated as verified for broadcasting by default
# (no SES/DKIM domain-verify flow in this build). Flip the column default
# and backfill existing rows so anything reading verified_for_sending
# directly (outside email_campaigns#email_inboxes) matches that product rule.
class DefaultEmailChannelsVerifiedForSending < ActiveRecord::Migration[7.2]
  def up
    return unless table_exists?(:channel_email)
    return unless column_exists?(:channel_email, :verified_for_sending)

    change_column_default :channel_email, :verified_for_sending, from: false, to: true
    execute "UPDATE channel_email SET verified_for_sending = TRUE WHERE verified_for_sending = FALSE"
  end

  def down
    return unless table_exists?(:channel_email)
    return unless column_exists?(:channel_email, :verified_for_sending)

    change_column_default :channel_email, :verified_for_sending, from: true, to: false
  end
end
