# RCS Broadcasting — reusable audience lists for campaign recipients.
# Ported from Floatchat-web-app's
# app/controllers/api/v1/accounts/broadcasting/contact_groups_controller.rb.
# `Current.account` -> `company_scope`. Dropped (heavy-infra-out-of-scope):
# `add_from_contacts` (pulling from a local Contact directory — this app's
# contacts live in the separate contact-api service, which exposes no
# search/list endpoint for inbox-api to call; the frontend's own recipient
# picker instead reuses its existing contact-api integration directly to
# build a raw recipient list) and the async CSV-import worker (this build
# imports synchronously — see #import_members).
class Api::ContactGroupsController < Api::BaseController
  before_action :set_contact_group, only: %i[show update destroy members import_members create_member]

  def index
    render_success Broadcasting::ContactGroup.where(company_scope).order(created_at: :desc).as_json
  end

  def show
    render_success @contact_group.as_json
  end

  def create
    group = Broadcasting::ContactGroup.new(contact_group_params.merge(company_uuid: Current.company_uuid))
    group.save!
    render_success group.as_json, status: :created
  end

  def update
    @contact_group.update!(contact_group_params)
    render_success @contact_group.as_json
  end

  def destroy
    @contact_group.destroy!
    head :no_content
  end

  def members
    render_success @contact_group.members.order(created_at: :desc).as_json
  end

  def create_member
    member = @contact_group.members.create!(member_params.to_h.merge(company_uuid: Current.company_uuid))
    @contact_group.refresh_contact_count
    render_success member.as_json, status: :created
  end

  # Synchronous CSV import (columns: phone, email, first_name, last_name,
  # company) — see this controller's own header comment for why this
  # skips the reference's async blob+worker path. Bad rows are skipped,
  # not fatal, so one malformed line doesn't abort the whole file.
  def import_members
    csv_file = params[:file]
    return render json: { success: false, error: { message: "No file provided" } }, status: :unprocessable_entity if csv_file.blank?

    imported = 0
    skipped = 0
    CSV.foreach(csv_file.path, headers: true, header_converters: :symbol) do |row|
      phone = row[:phone].to_s.strip
      email = row[:email].to_s.strip
      if phone.blank? && email.blank?
        skipped += 1
        next
      end

      @contact_group.members.create!(
        company_uuid: Current.company_uuid, phone: phone.presence, email: email.presence,
        first_name: row[:first_name].presence, last_name: row[:last_name].presence, company: row[:company].presence
      )
      imported += 1
    rescue ActiveRecord::RecordInvalid
      skipped += 1
    end
    @contact_group.refresh_contact_count

    render_success({ imported: imported, skipped: skipped, contact_count: @contact_group.reload.contact_count })
  end

  private

  def set_contact_group
    @contact_group = Broadcasting::ContactGroup.where(company_scope).find(params[:id])
  end

  def contact_group_params
    params.require(:contact_group).permit(:name, :description)
  end

  def member_params
    params.require(:member).permit(:phone, :email, :first_name, :last_name, :company)
  end
end
