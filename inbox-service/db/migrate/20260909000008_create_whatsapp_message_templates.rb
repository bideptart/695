# Phase 7, task #4 — WhatsApp template sync scaffold (see
# WhatsappTemplateSyncService's header comment). Mirrors the shape Meta's
# Graph API `GET /{business_account_id}/message_templates` returns per
# template (`name`/`category`/`language`/`status`/`components`), stored
# locally so an agent-facing UI can list approved templates without
# hitting Meta's API on every page load. `channel_whatsapp_id` rather
# than `inbox_id`: a template belongs to the WABA/channel, same as
# Chatwoot's own `whatsapp_templates` living on `channel_whatsapp`'s
# `message_templates` jsonb column — kept here as real rows instead of
# one big jsonb blob so `sync_whatsapp_templates` can upsert
# incrementally (Chatwoot's version overwrites the whole jsonb column
# each sync; this is a deliberate small improvement, not a parity port).
class CreateWhatsappMessageTemplates < ActiveRecord::Migration[7.1]
  def change
    create_table :whatsapp_message_templates do |t|
      t.string :company_uuid, null: false
      t.bigint :channel_whatsapp_id, null: false
      t.string :name, null: false
      t.string :category
      t.string :language
      t.string :status
      t.jsonb :components, default: []
      t.timestamps
    end
    add_index :whatsapp_message_templates, :channel_whatsapp_id
    add_index :whatsapp_message_templates, %i[channel_whatsapp_id name language], unique: true, name: "idx_wa_templates_channel_name_lang"
    add_foreign_key :whatsapp_message_templates, :channel_whatsapp, column: :channel_whatsapp_id
  end
end
