# Phase 7, task #8 — macro execution against one conversation. Nested
# under conversations (`POST /api/conversations/:conversation_id/
# macros/:id/execute`) rather than a flat `POST /api/macros/:id/execute`
# with conversation_id in the body — matches this repo's existing
# precedent for a conversation-scoped action on an otherwise-independent
# resource id (Api::Conversations::AssignmentsController,
# Api::Conversations::ParticipantsController), same shape here: the
# conversation is the route parent, the macro id is just which saved
# action-list to run against it. Macro CRUD itself
# (Api::MacrosController) stays flat/top-level, matching
# Api::CustomFiltersController — only *running* a macro is
# conversation-scoped.
class Api::Conversations::MacrosController < Api::BaseController
  before_action :set_conversation
  before_action :set_macro

  def execute
    MacroExecutionService.new(macro: @macro).perform(@conversation)
    render_success @conversation.reload.as_json
  end

  private

  def set_conversation
    @conversation = Conversation.where(company_scope).find(params[:conversation_id])
  end

  def set_macro
    @macro = Macro.where(company_scope).find(params[:id])
  end
end
