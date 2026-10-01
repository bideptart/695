# Chatwoot: Api::V1::Accounts::Conversations::AssignmentsController. Agent-
# bot assignment (assignee_type: "AgentBot") is dropped — agent bots are
# out of scope for this build.
class Api::Conversations::AssignmentsController < Api::BaseController
  before_action :set_conversation

  def create
    if params.key?(:assignee_uuid)
      assign_agent
    elsif params.key?(:team_id)
      assign_team
    else
      render_success(nil)
    end
  end

  private

  def assign_agent
    @conversation.assign_agent!(
      params[:assignee_uuid],
      target_name: params[:assignee_name]
    )
    render_success(@conversation.reload.as_json)
  end

  def assign_team
    team = params[:team_id].present? ? Team.where(company_scope).find(params[:team_id]) : nil
    @conversation.assign_team!(team)
    render_success(@conversation.reload.as_json)
  end

  def set_conversation
    @conversation = Conversation.where(company_scope).find(params[:conversation_id])
  end
end
