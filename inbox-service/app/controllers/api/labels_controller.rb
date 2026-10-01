class Api::LabelsController < Api::BaseController
  before_action :set_label, only: %i[update destroy]

  def index
    render_success Label.where(company_scope).as_json
  end

  def create
    label = Label.create!(label_params.merge(company_uuid: Current.company_uuid))
    render_success label.as_json, status: :created
  end

  def update
    @label.update!(label_params)
    render_success @label.as_json
  end

  def destroy
    @label.destroy
    head :no_content
  end

  private

  def set_label
    @label = Label.where(company_scope).find(params[:id])
  end

  def label_params
    params.require(:label).permit(:title, :color, :description, :show_on_sidebar)
  end
end
