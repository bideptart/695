# Trimmed from Floatchat-web-app's `attachments` table. `account_id` ->
# `company_uuid`. The actual file bytes live in ActiveStorage's own
# `active_storage_blobs`/`active_storage_attachments` tables (previous
# migration) — this table is inbox-api's own domain row (one per
# attachment, `has_one_attached :file` links it to its blob), matching
# Chatwoot's own split between `Attachment` (domain) and ActiveStorage
# (bytes).
class CreateAttachments < ActiveRecord::Migration[7.1]
  def change
    create_table :attachments do |t|
      t.string :company_uuid, null: false
      t.bigint :message_id, null: false
      t.integer :file_type, default: 0, null: false
      t.string :external_url
      t.string :fallback_title
      t.string :extension
      t.float :coordinates_lat, default: 0.0
      t.float :coordinates_long, default: 0.0
      t.jsonb :meta, default: {}
      t.timestamps
    end
    add_index :attachments, :company_uuid
    add_index :attachments, :message_id
    add_foreign_key :attachments, :messages
  end
end
