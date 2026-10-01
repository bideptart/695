# Replaces the just-dropped `rcs_templates` (see DropLegacyRcsTables)
# with a table matching Floatchat-web-app's own `bc_rcs_templates`
# exactly (app/models/broadcasting/rcs_template.rb + its two follow-up
# migrations add_inbox_id_to_bc_rcs_templates/add_suggestions_to_bc_rcs_templates
# — schema.rb there is stale and doesn't show either column, but both
# migration files exist and are what the model's own schema-annotation
# comment reflects): account_id -> company_uuid, and
# `channel_rcs_infobip_id` -> `inbox_id` (the reference links a template
# to the Inbox — its "registered brand" — not directly to the channel
# row, same as bc_rcs_campaigns already does here). Flat body_text/
# rich_card/carousel_cards/suggestions columns replace this table's old
# single `content` jsonb blob; Api::RcsTemplatesController translates
# between these and the frontend's existing nested `content: {...}`
# request/response shape so no frontend changes are needed.
class CreateBcRcsTemplates < ActiveRecord::Migration[7.2]
  def change
    create_table :bc_rcs_templates do |t|
      t.string :company_uuid, null: false
      t.string :name, null: false, limit: 200
      t.text :body_text, null: false
      t.string :status, null: false, default: "draft", limit: 20
      t.string :rejection_reason, limit: 500
      t.string :message_kind, null: false, default: "text", limit: 20
      t.jsonb :rich_card
      t.jsonb :carousel_cards
      t.jsonb :suggestions
      t.bigint :inbox_id
      t.timestamps
    end
    add_index :bc_rcs_templates, :company_uuid
    add_index :bc_rcs_templates, %i[company_uuid status]
    add_index :bc_rcs_templates, :inbox_id
    add_foreign_key :bc_rcs_templates, :inboxes, column: :inbox_id
  end
end
