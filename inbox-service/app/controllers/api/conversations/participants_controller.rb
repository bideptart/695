# Trimmed from Floatchat-web-app's
# Api::V1::Accounts::Conversations::ParticipantsController. `params[:user_ids]`
# (integers) -> `params[:user_uuids]` (default-api User uuids, plan §3a).
class Api::Conversations::ParticipantsController < Api::BaseController
  before_action :set_conversation

  def show
    render_success @conversation.participant_uuids
  end

  def create
    render_success add_participants(participant_uuids_param)
  end

  def update
    add_participants(participant_uuids_param)
    remove_participants(@conversation.participant_uuids - participant_uuids_param)
    render_success @conversation.participant_uuids
  end

  def destroy
    remove_participants(participant_uuids_param)
    render_success(nil)
  end

  private

  def add_participants(user_uuids)
    user_uuids.each { |uuid| @conversation.conversation_participants.find_or_create_by!(user_uuid: uuid) }
    @conversation.participant_uuids
  end

  def remove_participants(user_uuids)
    @conversation.conversation_participants.where(user_uuid: user_uuids).destroy_all
  end

  def set_conversation
    @conversation = Conversation.where(company_scope).find(params[:conversation_id])
  end

  def participant_uuids_param
    Array(params[:user_uuids])
  end
end
