# Phase 7, task #8 — full CRUD for Macro, matching
# Api::CustomFiltersController's exact shape (a company-scoped, named,
# jsonb-payload-holding resource with no per-user scoping — unlike
# CustomFilter, a Macro isn't scoped to the creating agent, matching
# Chatwoot's own account-wide Macro visibility).
class Api::MacrosController < Api::BaseController
  before_action :set_macro, only: %i[update destroy]

  def index
    render_success Macro.where(company_scope).as_json
  end

  def create
    macro = Macro.create!(macro_params.merge(company_uuid: Current.company_uuid))
    render_success macro.as_json, status: :created
  end

  def update
    @macro.update!(macro_params)
    render_success @macro.as_json
  end

  def destroy
    @macro.destroy
    head :no_content
  end

  private

  def set_macro
    @macro = Macro.where(company_scope).find(params[:id])
  end

  def macro_params
    params.require(:macro).permit(:name, actions: [:action_name, { action_params: {} }])
  end
end
