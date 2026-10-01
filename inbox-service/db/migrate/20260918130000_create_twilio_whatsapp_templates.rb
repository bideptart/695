# Local drafts + Twilio Content SID tracking for WhatsApp templates on
# Channel::TwilioSms (medium: whatsapp). Parallel to whatsapp_message_templates
# for Channel::Whatsapp / Meta Cloud — submit creates Content via
# content.twilio.com then requests WhatsApp approval.
class CreateTwilioWhatsappTemplates < ActiveRecord::Migration[7.1]
  def change
    create_table :twilio_whatsapp_templates do |t|
      t.string :company_uuid, null: false
      t.bigint :channel_twilio_sms_id, null: false
      t.string :name, null: false
      t.string :language
      t.string :category
      t.string :status, default: "draft"
      t.jsonb :components, default: []
      t.string :content_sid
      t.text :rejection_reason
      t.datetime :submitted_at
      t.datetime :approved_at
      t.timestamps
    end

    add_index :twilio_whatsapp_templates, :channel_twilio_sms_id
    add_index :twilio_whatsapp_templates, %i[channel_twilio_sms_id name language],
              unique: true, name: "idx_twilio_wa_templates_channel_name_lang"
    add_foreign_key :twilio_whatsapp_templates, :channel_twilio_sms, column: :channel_twilio_sms_id, on_delete: :cascade
  end
end
