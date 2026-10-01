# Full CRUD, matching Api::TeamsController's shape exactly (index/show/
# create/update/destroy, company-scoped).
class Api::SlaPoliciesController < Api::BaseController
  before_action :set_sla_policy, only: %i[show update destroy]

  def index
    render_success SlaPolicy.where(company_scope).order(:name).as_json
  end

  def show
    render_success @sla_policy.as_json
  end

  def create
    policy = SlaPolicy.create!(sla_policy_params.merge(company_uuid: Current.company_uuid))
    render_success policy.as_json, status: :created
  end

  def update
    @sla_policy.update!(sla_policy_params)
    render_success @sla_policy.as_json
  end

  def destroy
    @sla_policy.destroy
    head :no_content
  end

  private

  def set_sla_policy
    @sla_policy = SlaPolicy.where(company_scope).find(params[:id])
  end

  def sla_policy_params
    params.require(:sla_policy).permit(
      :name, :description, :first_response_time_threshold, :next_response_time_threshold,
      :resolution_time_threshold, :only_during_business_hours
    )
  end
end
