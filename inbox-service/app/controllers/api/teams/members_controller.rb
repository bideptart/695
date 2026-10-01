# Trimmed from Floatchat-web-app's Api::V1::Accounts::TeamMembersController.
# `params[:user_ids]` (integers) -> `params[:user_uuids]` (default-api User
# uuids, plan §3a). Chatwoot validates incoming ids against
# `@team.account.user_ids` (a local Users table); inbox-api has no local
# Users table to validate against, so membership uuids are stored as
# provided — same trust boundary as assignee_uuid/contact_uuid elsewhere
# in this service.
class Api::Teams::MembersController < Api::BaseController
  before_action :set_team

  def index
    render_success @team.member_uuids
  end

  # Replaces the full membership list with the given user_uuids (adds the
  # new ones, removes anything not in the list) — matches the source
  # controller's #update semantics, including wrapping each mutation in
  # ActiveRecord::Base.transaction (matches Api::V1::Accounts::TeamMembersController#create/#update/#destroy) -- #update calls
  # add_members then remove_members as two separate statements, so
  # without the transaction a failure in the second would leave the
  # first applied.
  def create
    ActiveRecord::Base.transaction { @team.add_members(member_uuids_param) }
    render_success @team.member_uuids
  end

  def update
    ActiveRecord::Base.transaction do
      @team.add_members(member_uuids_param)
      @team.remove_members(@team.member_uuids - member_uuids_param)
    end
    render_success @team.member_uuids
  end

  def destroy
    ActiveRecord::Base.transaction { @team.remove_members(member_uuids_param) }
    render_success @team.member_uuids
  end

  private

  def set_team
    @team = Team.where(company_scope).find(params[:team_id])
  end

  def member_uuids_param
    Array(params[:user_uuids])
  end
end
