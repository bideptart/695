class Api::CannedResponsesController < Api::BaseController
  before_action :set_canned_response, only: %i[update destroy]

  def index
    scope = CannedResponse.for_company(Current.company_uuid)
    scope = scope.search(params[:search]) if params[:search].present?
    render_success scope.order(:short_code).as_json
  end

  def create
    canned = CannedResponse.create!(
      company_uuid: Current.company_uuid,
      short_code: canned_params[:short_code],
      content: canned_params[:content]
    )
    render_success canned.as_json, status: :created
  end

  def update
    @canned_response.update!(canned_params)
    render_success @canned_response.as_json
  end

  def destroy
    @canned_response.destroy
    head :no_content
  end

  private

  def set_canned_response
    @canned_response = CannedResponse.for_company(Current.company_uuid).find(params[:id])
  end

  def canned_params
    params.require(:canned_response).permit(:short_code, :content)
  end
end
