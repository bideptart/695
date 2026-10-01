# `conversations.team_id` was created as an inert nullable bigint column
# up front (see CreateConversations) since Teams weren't in scope yet.
# Now that `teams` exists, wire up the real index + FK.
class LinkTeamsToConversations < ActiveRecord::Migration[7.1]
  def change
    add_index :conversations, :team_id
    add_foreign_key :conversations, :teams
  end
end
