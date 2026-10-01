# Trimmed from Floatchat-web-app's Api::V1::Accounts::InboxMembersController.
# `params[:user_ids]` (integers) -> `params[:user_uuids]` (default-api
# User uuids, plan §3a). Same trust boundary as Api::Teams::MembersController
# — inbox-api has no local Users table to validate uuids against.
class Api::Inboxes::MembersController < Api::BaseController
  before_action :set_inbox

  def index
    render_success @inbox.member_uuids
  end

  # Replaces the full membership list with the given user_uuids (adds the
  # new ones, removes anything not in the list) — matches the source
  # controller's #update semantics, including wrapping each mutation in
  # ActiveRecord::Base.transaction (matches Api::V1::Accounts::InboxMembersController#create/#update/#destroy) -- #update calls
  # add_members then remove_members as two separate statements, so
  # without the transaction a failure in the second would leave the
  # first applied.
  def create
    ActiveRecord::Base.transaction { @inbox.add_members(member_uuids_param) }
    render_success @inbox.member_uuids
  end

  def update
    ActiveRecord::Base.transaction do
      @inbox.add_members(member_uuids_param)
      @inbox.remove_members(@inbox.member_uuids - member_uuids_param)
    end
    render_success @inbox.member_uuids
  end

  def destroy
    ActiveRecord::Base.transaction { @inbox.remove_members(member_uuids_param) }
    render_success @inbox.member_uuids
  end

  private

  def set_inbox
    @inbox = Inbox.where(company_scope).find(params[:inbox_id])
  end

  def member_uuids_param
    Array(params[:user_uuids])
  end
end
