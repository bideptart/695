# Platform-admin SMS template review — cross-company list / approve / reject.
# Quick templates auto-approve on create; this surface is for DLT templates.
module Api
  module Internal
    class SmsTemplatesController < ActionController::API
      include InternalSmsCompliance

      before_action :set_template, only: %i[show approve reject]

      def index
        scope = ::Broadcasting::SmsTemplate.order(created_at: :desc)
        scope = apply_status_filter(scope)
        scope = apply_search_filter(scope, %w[name dlt_template_id company_uuid])
        render json: { success: true, data: paginate_scope(scope) }
      end

      def show
        render json: { success: true, data: @template.as_admin_json }
      end

      def approve
        render_approve!(@template, :sms_template_updated)
      end

      def reject
        render_reject!(@template, :sms_template_updated)
      end

      private

      def set_template
        @template = ::Broadcasting::SmsTemplate.find(params[:id])
      end
    end
  end
end
