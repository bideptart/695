module Api
  module Broadcasting
    # Broadcasting SMS templates (DLT + Quick). Separate from sms-api Mongo
    # templates — lives next to rcs_templates in inbox-api. Approve/reject
    # were removed from here (rcs-sender-super-admin-only.md) -- platform
    # review only, via Api::Internal::SmsTemplatesController + admin-portal.
    class SmsTemplatesController < Api::Broadcasting::BaseController
      before_action :set_sms_template, only: %i[show update destroy]

      def index
        templates = ::Broadcasting::SmsTemplate.where(company_scope).order(updated_at: :desc)
        templates = templates.where(status: params[:status]) if params[:status].present?
        templates = templates.where("name ILIKE ?", "%#{params[:search]}%") if params[:search].present?
        render_success(templates.map(&:as_api_json))
      end

      def show
        render_success @sms_template.as_api_json
      end

      def create
        template = ::Broadcasting::SmsTemplate.new(
          sms_template_params.merge(
            company_uuid: Current.company_uuid,
            submitted_by_user_uuid: Current.user_uuid
          )
        )
        template.save!
        EventPublisher.sms_template_updated(template)
        render_success template.as_api_json, status: :created
      end

      def update
        @sms_template.update!(sms_template_params)
        EventPublisher.sms_template_updated(@sms_template)
        render_success @sms_template.as_api_json
      end

      def destroy
        @sms_template.destroy!
        head :no_content
      end

      private

      def set_sms_template
        @sms_template = ::Broadcasting::SmsTemplate.where(company_scope).find(params[:id])
      end

      def sms_template_params
        params.require(:sms_template).permit(
          :name, :message, :dlt_template_id, :media_type, :sms_sender_id_id
        )
      end
    end
  end
end
