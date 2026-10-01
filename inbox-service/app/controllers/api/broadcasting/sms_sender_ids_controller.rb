module Api
  module Broadcasting
    # Sender ID (header) registration against an approved DLT entity.
    # Approve/reject were removed from here (rcs-sender-super-admin-only.md)
    # -- platform review only, via Api::Internal::SmsSenderIdsController +
    # admin-portal.
    class SmsSenderIdsController < Api::Broadcasting::BaseController
      before_action :set_sms_sender_id, only: %i[show destroy]

      def index
        senders = ::Broadcasting::SmsSenderId.where(company_scope).order(created_at: :desc)
        render_success(senders.map(&:as_api_json))
      end

      def show
        render_success @sms_sender_id.as_api_json
      end

      def create
        sender = ::Broadcasting::SmsSenderId.new(
          sms_sender_id_params.merge(
            company_uuid: Current.company_uuid,
            submitted_by_user_uuid: Current.user_uuid,
            status: "pending"
          )
        )
        sender.save!
        EventPublisher.sms_sender_id_updated(sender)
        render_success sender.as_api_json, status: :created
      end

      def destroy
        @sms_sender_id.destroy!
        head :no_content
      end

      private

      def set_sms_sender_id
        @sms_sender_id = ::Broadcasting::SmsSenderId.where(company_scope).find(params[:id])
      end

      def sms_sender_id_params
        params.require(:sms_sender_id).permit(
          :sender_id, :dlt_id, :header, :entity, :operator, :dlt_entity_id
        )
      end
    end
  end
end
