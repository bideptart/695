# Phase 7, task #3 — WhatsApp dual-provider support. Channel::Whatsapp
# was Cloud-API-only (see its model's original header comment, and
# CreateChannelWhatsapp's — "Chatwoot's `default` (360dialog) provider
# isn't relevant here" was true when Phase 2 shipped against UCASS's
# Meta App credentials specifically; this task adds it back as an
# alternative provider rather than replacing Cloud API).
#
# `provider` mirrors Chatwoot's own `channel_whatsapp.provider` column
# (`"whatsapp_cloud"` vs `"default"` there; kept as the more readable
# `"whatsapp_360dialog"` here rather than copying Chatwoot's
# `"default"` naming verbatim). `d360_api_key` is Tier 2 (plan §6a):
# encrypted at rest, same mechanism as this table's own `access_token`.
class AddProviderToChannelWhatsapp < ActiveRecord::Migration[7.1]
  def change
    add_column :channel_whatsapp, :provider, :string, default: "whatsapp_cloud", null: false
    add_column :channel_whatsapp, :d360_api_key, :text
  end
end
