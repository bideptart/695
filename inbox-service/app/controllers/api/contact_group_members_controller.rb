# Ported from Floatchat-web-app's
# app/controllers/api/v1/accounts/broadcasting/contact_group_members_controller.rb.
class Api::ContactGroupMembersController < Api::BaseController
  before_action :set_member

  def update
    @member.update!(member_params)
    render_success @member.as_json
  end

  def destroy
    @member.contact_group.tap do |group|
      @member.destroy!
      group.refresh_contact_count
    end
    head :no_content
  end

  private

  def set_member
    group = Broadcasting::ContactGroup.where(company_scope).find(params[:contact_group_id])
    @member = group.members.find(params[:id])
  end

  def member_params
    params.require(:member).permit(:phone, :email, :first_name, :last_name, :company)
  end
end
