module Api
  module Internal
    class ContactPurgeController < ActionController::API
      rescue_from ActionController::ParameterMissing, with: ->(e) { render json: { success: false, error: { message: e.message } }, status: :bad_request }
      
      include InternalServiceAuthenticatable

      # POST /api/internal/contacts/purge_conversations
      # Called by contact-api Phase 2 when an agent deletes a contact.
      # Hard-deletes all conversations (and their messages/labels/
      # participants via dependent: :destroy_async) for the given
      # contact_uuids scoped to the company.
      def purge_conversations
        contact_uuids = params.require(:contact_uuids)
        company_uuid  = params.require(:company_uuid)

        conversations = Conversation.where(
          contact_uuid: contact_uuids,
          company_uuid: company_uuid
        )
        deleted_count = conversations.count
        conversations.destroy_all   # cascades messages, labels, participants

        render json: { success: true, data: { deleted_count: deleted_count } }
      end

      private

      def internal_secret_env_var
        "PRIVATE_CALL_SECRET"
      end
    end
  end
end
