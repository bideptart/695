# Trimmed from Floatchat-web-app's `teams` table. `account_id` ->
# `company_uuid` (plan §3a — Companies live in default-api, not here).
class CreateTeams < ActiveRecord::Migration[7.1]
  def change
    create_table :teams do |t|
      t.string :company_uuid, null: false
      t.string :name, null: false
      t.text :description
      t.boolean :allow_auto_assign, default: true
      t.timestamps
    end
    add_index :teams, %i[company_uuid name], unique: true
  end
end
