# Trimmed from Floatchat-web-app's `channel_twilio_sms` table. `account_id`
# -> `company_uuid`. One table backs both Twilio SMS and Twilio WhatsApp,
# same as Chatwoot's real schema — `medium` picks which. `auth_token` and
# `api_key_secret` are Tier 2 (plan §6a): encrypted at rest, same mechanism
# as every other channel's provider secret. Exactly one of
# `messaging_service_sid`/`phone_number` is required (model-level XOR
# validation, matching Chatwoot's own `Channel::TwilioSms` validation) —
# a Messaging Service SID lets Twilio pick a sender from a pool, a bare
# `phone_number` sends from one fixed number.
class CreateChannelTwilioSms < ActiveRecord::Migration[7.1]
  def change
    create_table :channel_twilio_sms do |t|
      t.string :company_uuid, null: false
      t.string :medium, null: false, default: "sms"
      t.string :account_sid, null: false
      t.text :auth_token
      t.string :api_key_sid
      t.text :api_key_secret
      t.string :messaging_service_sid
      t.string :phone_number
      t.timestamps
    end
    add_index :channel_twilio_sms, :messaging_service_sid, unique: true
    add_index :channel_twilio_sms, :phone_number, unique: true
    add_index :channel_twilio_sms, :company_uuid
  end
end
