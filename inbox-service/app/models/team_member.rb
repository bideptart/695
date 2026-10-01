# Trimmed from Floatchat-web-app's app/models/team_member.rb. `user_id` ->
# `user_uuid` (plan §3a).
class TeamMember < ApplicationRecord
  self.table_name = "team_members"

  belongs_to :team

  validates :user_uuid, presence: true, uniqueness: { scope: :team_id }
end
