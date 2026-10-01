# Chatwoot-style "last template sync attempt" stamps used by
# Channels::Whatsapp::TemplatesSyncSchedulerJob to pick stale Meta
# (channel_whatsapp) and Twilio Content (channel_twilio_sms) channels.
# Nullable: NULL means never synced (treated as stale by the scheduler).
# Stamped via update_column even when the upstream API fails, so bad
# credentials cannot monopolize the 25-channel batch forever.
#
# Idempotent: safe to re-run if columns already exist.
class AddTemplateSyncTimestampsToChannels < ActiveRecord::Migration[7.2]
  def up
    if table_exists?(:channel_whatsapp) && !column_exists?(:channel_whatsapp, :message_templates_last_updated)
      add_column :channel_whatsapp, :message_templates_last_updated, :datetime
    end

    if table_exists?(:channel_twilio_sms) && !column_exists?(:channel_twilio_sms, :content_templates_last_updated)
      add_column :channel_twilio_sms, :content_templates_last_updated, :datetime
    end
  end

  def down
    if table_exists?(:channel_whatsapp) && column_exists?(:channel_whatsapp, :message_templates_last_updated)
      remove_column :channel_whatsapp, :message_templates_last_updated
    end

    if table_exists?(:channel_twilio_sms) && column_exists?(:channel_twilio_sms, :content_templates_last_updated)
      remove_column :channel_twilio_sms, :content_templates_last_updated
    end
  end
end
