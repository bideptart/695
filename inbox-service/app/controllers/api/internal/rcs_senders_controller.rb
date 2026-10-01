# Platform-admin RCS sender review — cross-company list / show / approve /
# reject. Proxied by default-api Admin::RcsComplianceController, same hop
# as Api::Internal::DltEntitiesController/SmsSenderIdsController/
# SmsTemplatesController (rcs-sender-super-admin-only.md).
#
# Unlike those three (whose approve/reject just flip Broadcasting::
# Approvable's status column), approve here does real work: it's the
# same InfobipRcsSenderRegistrationService call and three-way
# approved/rejected/pending branch that used to live in
# Api::InboxesController#approve_rcs_sender before company-admin
# approval was removed in favor of this platform-only queue. Reject stays
# a plain manual rejection (no Infobip call), same as before.
module Api
  module Internal
    class RcsSendersController < ActionController::API
      include InternalSmsCompliance

      before_action :set_channel, only: %i[show approve reject]

      def index
        scope = ::Channel::RcsInfobip.order(created_at: :desc)
        scope = apply_status_filter(scope)
        scope = apply_search_filter(scope, %w[sender_name brand_name display_name company_uuid])
        render json: { success: true, data: paginate_scope(scope) }
      end

      def show
        render json: { success: true, data: @channel.as_admin_json }
      end

      def approve
        return render_not_submitted unless @channel.setup_step.to_i >= 3

        result = InfobipRcsSenderRegistrationService.new(@channel).call

        case result.outcome
        when :approved
          @channel.update!(status: "approved", rejection_reason: nil,
                            infobip_sender_status: result.infobip_sender_status, infobip_agent_id: result.infobip_agent_id)
        when :rejected
          # Prefixed so this reads distinctly from a rejection a platform
          # admin typed in themselves through #reject below (no prefix
          # there) -- same single rejection_reason column carries both,
          # same convention the removed Api::InboxesController#approve_rcs_sender
          # used.
          @channel.update!(status: "rejected", rejection_reason: "Infobip: #{result.reason}",
                            infobip_sender_status: result.infobip_sender_status, infobip_agent_id: result.infobip_agent_id)
        when :pending
          @channel.update!(infobip_sender_status: result.infobip_sender_status, infobip_agent_id: result.infobip_agent_id)
        end

        EventPublisher.rcs_sender_updated(@channel)
        render json: { success: true, data: @channel.as_admin_json }
      rescue InfobipRcsSenderRegistrationService::ConfigurationError => e
        render json: { success: false, error: { message: e.message } }, status: :unprocessable_entity
      rescue InfobipRcsSenderRegistrationService::GatewayError => e
        render json: { success: false, error: { message: "Infobip service error — please try again later: #{e.message}" } }, status: :bad_gateway
      end

      def reject
        return render_not_submitted unless @channel.setup_step.to_i >= 3

        reason = params[:rejection_reason].to_s.strip
        if reason.blank?
          return render json: { success: false, error: { message: "A rejection reason is required" } },
                        status: :unprocessable_entity
        end

        @channel.update!(status: "rejected", rejection_reason: reason)
        EventPublisher.rcs_sender_updated(@channel)
        render json: { success: true, data: @channel.as_admin_json }
      end

      private

      def set_channel
        @channel = ::Channel::RcsInfobip.find(params[:id])
      end

      def render_not_submitted
        render json: { success: false, error: { message: "This sender hasn't been submitted for review yet" } },
               status: :unprocessable_entity
      end
    end
  end
end
