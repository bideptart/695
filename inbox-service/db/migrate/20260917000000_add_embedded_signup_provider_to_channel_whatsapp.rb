class AddEmbeddedSignupProviderToChannelWhatsapp < ActiveRecord::Migration[7.2]
  # Distinguishes WHICH Tech Provider's Meta App actually ran Embedded
  # Signup for this channel -- separate from `provider` (whatsapp_cloud/
  # whatsapp_360dialog), which only says which Graph API surface sends
  # messages. Both this deployment's own app and Infobip's app produce a
  # plain provider: "whatsapp_cloud" channel (see
  # MetaEmbeddedSignupService's `provider:` kwarg header comment for why
  # no separate channel type is needed) -- this column is purely
  # informational, for the inbox settings page's "API Provider" display
  # (whatsapp-inbox-settings.tsx), not used in any send/receive logic.
  # nil/blank -> this deployment's own Meta App; "infobip" -> Infobip's.
  def change
    add_column :channel_whatsapp, :embedded_signup_provider, :string
  end
end
