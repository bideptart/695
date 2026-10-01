# Trimmed from Floatchat-web-app's app/models/team.rb. `account_id` ->
# `company_uuid` (plan §3a). Chatwoot's `members`/`add_members`/
# `remove_members` (through TeamMember -> User) are kept, just operating
# on `user_uuid` strings instead of local User records — inbox-api has no
# local Users table (plan §3a), so no existence check is made against
# default-api here; the caller's own default-api verify-token auth is
# what's trusted (same pattern as assignee_uuid/contact_uuid elsewhere).
class Team < ApplicationRecord
  self.table_name = "teams"

  has_many :team_members, dependent: :destroy
  has_many :conversations, dependent: :nullify

  validates :name, presence: true, uniqueness: { scope: :company_uuid }
  validates :company_uuid, presence: true

  before_validation { self.name = name.downcase if name.present? }

  def member_uuids
    team_members.pluck(:user_uuid)
  end

  # @param user_uuids [Array<String>]
  def add_members(user_uuids)
    (user_uuids - member_uuids).each { |uuid| team_members.create!(user_uuid: uuid) }
    reload.member_uuids
  end

  # @param user_uuids [Array<String>]
  def remove_members(user_uuids)
    team_members.where(user_uuid: user_uuids).destroy_all
    reload.member_uuids
  end
end
