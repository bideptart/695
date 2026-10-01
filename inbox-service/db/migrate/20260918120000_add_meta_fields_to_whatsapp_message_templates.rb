# Meta submit/sync fields for WhatsApp templates created against a
# Channel::Whatsapp (Embedded Signup / Cloud API). Mirrors the reference
# WhatsappInfobipTemplate columns used by Floatchat-web-app's Broadcasting
# template builder so draft -> pending -> approved|rejected can be tracked
# locally after Graph API submit.
#
# Idempotent: safe to re-run if columns already exist (e.g. after a local
# rename/re-stamp of this migration version).
class AddMetaFieldsToWhatsappMessageTemplates < ActiveRecord::Migration[7.1]
  def up
    return unless table_exists?(:whatsapp_message_templates)

    add_column :whatsapp_message_templates, :meta_template_id, :string unless column_exists?(:whatsapp_message_templates, :meta_template_id)
    add_column :whatsapp_message_templates, :rejection_reason, :text unless column_exists?(:whatsapp_message_templates, :rejection_reason)
    add_column :whatsapp_message_templates, :submitted_at, :datetime unless column_exists?(:whatsapp_message_templates, :submitted_at)
    add_column :whatsapp_message_templates, :approved_at, :datetime unless column_exists?(:whatsapp_message_templates, :approved_at)
  end

  def down
    return unless table_exists?(:whatsapp_message_templates)

    remove_column :whatsapp_message_templates, :approved_at if column_exists?(:whatsapp_message_templates, :approved_at)
    remove_column :whatsapp_message_templates, :submitted_at if column_exists?(:whatsapp_message_templates, :submitted_at)
    remove_column :whatsapp_message_templates, :rejection_reason if column_exists?(:whatsapp_message_templates, :rejection_reason)
    remove_column :whatsapp_message_templates, :meta_template_id if column_exists?(:whatsapp_message_templates, :meta_template_id)
  end
end
