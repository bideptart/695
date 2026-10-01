# Phase 7, task #1 — Reauthorizable (see app/models/concerns/
# reauthorizable.rb's header comment). Added to the four Phase 2
# OAuth/token-based channels only (Chatwoot's real Reauthorizable is
# mixed into these same channel types plus a couple this build doesn't
# have, e.g. Line): Channel::Whatsapp/Channel::FacebookPage/
# Channel::Instagram/Channel::Telegram. Channel::WhatsappInfobip/
# Channel::RcsInfobip/Channel::TwilioSms (Phase 3) use static API-key/
# account-credential auth, not an OAuth/bot token a provider can
# unilaterally revoke out from under this app the same way, so they're
# deliberately not included here.
class AddReauthorizationRequiredToChannels < ActiveRecord::Migration[7.1]
  def change
    add_column :channel_whatsapp, :reauthorization_required, :boolean, default: false, null: false
    add_column :channel_facebook_pages, :reauthorization_required, :boolean, default: false, null: false
    add_column :channel_instagram, :reauthorization_required, :boolean, default: false, null: false
    add_column :channel_telegram, :reauthorization_required, :boolean, default: false, null: false
  end
end
