class Api::TeamsController < Api::BaseController
  before_action :set_team, only: %i[show update destroy]

  def index
    render_success Team.where(company_scope).order(:name).as_json(methods: :member_uuids)
  end

  def show
    render_success @team.as_json(methods: :member_uuids)
  end

  def create
    team = Team.create!(team_params.merge(company_uuid: Current.company_uuid))
    render_success team.as_json(methods: :member_uuids), status: :created
  end

  def update
    @team.update!(team_params)
    render_success @team.as_json(methods: :member_uuids)
  end

  def destroy
    @team.destroy
    head :no_content
  end

  private

  def set_team
    @team = Team.where(company_scope).find(params[:id])
  end

  def team_params
    params.require(:team).permit(:name, :description, :allow_auto_assign)
  end
end
