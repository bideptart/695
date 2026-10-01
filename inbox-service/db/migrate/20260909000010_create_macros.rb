# Phase 7, task #8 — Chatwoot's Macro: a named, saved list of actions an
# agent can run against a conversation in one click (add a private
# note/send a message, add a label, assign an agent, ...). `actions`
# (jsonb array of `{"action_name": ..., "action_params": {...}}`)
# mirrors Chatwoot's own `macros.actions` column shape exactly.
class CreateMacros < ActiveRecord::Migration[7.1]
  def change
    create_table :macros do |t|
      t.string :company_uuid, null: false
      t.string :name, null: false
      t.jsonb :actions, default: [], null: false
      t.timestamps
    end
    add_index :macros, :company_uuid
  end
end
