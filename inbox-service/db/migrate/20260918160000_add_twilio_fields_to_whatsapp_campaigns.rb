# Allow WhatsApp campaigns to send from either Meta Cloud (channel_whatsapp)
# or Twilio WhatsApp (channel_twilio_sms + Twilio Content template), matching
# Floatchat-web-app's ContentSid Messages.create path.
class AddTwilioFieldsToWhatsappCampaigns < ActiveRecord::Migration[7.1]
  def change
    change_column_null :whatsapp_campaigns, :channel_whatsapp_id, true

    add_column :whatsapp_campaigns, :channel_twilio_sms_id, :bigint
    add_column :whatsapp_campaigns, :twilio_whatsapp_template_id, :bigint

    add_index :whatsapp_campaigns, :channel_twilio_sms_id
    add_index :whatsapp_campaigns, :twilio_whatsapp_template_id

    add_foreign_key :whatsapp_campaigns, :channel_twilio_sms, column: :channel_twilio_sms_id
    add_foreign_key :whatsapp_campaigns, :twilio_whatsapp_templates, column: :twilio_whatsapp_template_id
  end
end
