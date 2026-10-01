class Api::CustomFiltersController < Api::BaseController
  before_action :set_custom_filter, only: %i[update destroy]

  def index
    render_success CustomFilter.where(company_scope.merge(user_uuid: Current.user_uuid)).as_json
  end

  def create
    filter = CustomFilter.create!(filter_params.merge(company_uuid: Current.company_uuid, user_uuid: Current.user_uuid))
    render_success filter.as_json, status: :created
  end

  def update
    @custom_filter.update!(filter_params)
    render_success @custom_filter.as_json
  end

  def destroy
    @custom_filter.destroy
    head :no_content
  end

  private

  def set_custom_filter
    @custom_filter = CustomFilter.where(company_scope.merge(user_uuid: Current.user_uuid)).find(params[:id])
  end

  def filter_params
    params.require(:custom_filter).permit(:name, :filter_type, query: {})
  end
end
