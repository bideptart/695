# Trimmed from Floatchat-web-app's `team_members` join table. `user_id` ->
# `user_uuid` (plan §3a — Users live in default-api, not here; membership
# is stored as a plain uuid string, not validated against default-api at
# write time, matching the existing `assignee_uuid`/`contact_uuid` pattern
# elsewhere in this schema).
class CreateTeamMembers < ActiveRecord::Migration[7.1]
  def change
    create_table :team_members do |t|
      t.bigint :team_id, null: false
      t.string :user_uuid, null: false
      t.timestamps
    end
    add_index :team_members, %i[team_id user_uuid], unique: true
    add_index :team_members, :user_uuid
    add_foreign_key :team_members, :teams
  end
end
