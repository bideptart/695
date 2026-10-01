# Platform-admin SMS sender ID review — cross-company list / approve / reject.
module Api
  module Internal
    class SmsSenderIdsController < ActionController::API
      include InternalSmsCompliance

      before_action :set_sender, only: %i[show approve reject]

      def index
        scope = ::Broadcasting::SmsSenderId.order(created_at: :desc)
        scope = apply_status_filter(scope)
        scope = apply_search_filter(scope, %w[sender_id header entity dlt_id company_uuid])
        render json: { success: true, data: paginate_scope(scope) }
      end

      def show
        render json: { success: true, data: @sender.as_admin_json }
      end

      def approve
        render_approve!(@sender, :sms_sender_id_updated)
      end

      def reject
        render_reject!(@sender, :sms_sender_id_updated)
      end

      private

      def set_sender
        @sender = ::Broadcasting::SmsSenderId.find(params[:id])
      end
    end
  end
end
