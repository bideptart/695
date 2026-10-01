# Trimmed from Floatchat-web-app's `inbox_members` join table (Chatwoot:
# InboxMember, app/models/inbox_member.rb). `user_id` -> `user_uuid` (plan
# §3a — Users live in default-api; membership is a plain uuid string, not
# validated against default-api at write time, same pattern as
# team_members/assignee_uuid elsewhere). This is the agent-access-control
# table gap-audit 1.2b/§2 called out as a prerequisite for auto-assignment
# (Task #25): it defines the eligible-agent pool for an inbox's
# round-robin queue.
class CreateInboxMembers < ActiveRecord::Migration[7.1]
  def change
    create_table :inbox_members do |t|
      t.bigint :inbox_id, null: false
      t.string :user_uuid, null: false
      t.timestamps
    end
    add_index :inbox_members, %i[inbox_id user_uuid], unique: true
    add_index :inbox_members, :user_uuid
    add_foreign_key :inbox_members, :inboxes
  end
end
