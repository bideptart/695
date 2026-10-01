# Align WhatsApp broadcast tables with Floatchat-web-app / RCS naming:
# bc_whatsapp_campaigns, bc_whatsapp_recipients, FK whatsapp_message_id.
class RenameWhatsappCampaignsToBc < ActiveRecord::Migration[7.1]
  def change
    rename_table :whatsapp_campaigns, :bc_whatsapp_campaigns
    rename_table :whatsapp_campaign_recipients, :bc_whatsapp_recipients

    rename_column :bc_whatsapp_recipients, :whatsapp_campaign_id, :whatsapp_message_id
  end
end
