# Platform-admin DLT entity review — cross-company list / show / approve /
# reject / document download. Proxied by default-api Admin::SmsComplianceController.
module Api
  module Internal
    class DltEntitiesController < ActionController::API
      include InternalSmsCompliance

      before_action :set_entity, only: %i[show approve reject download_document]

      def index
        scope = ::Broadcasting::DltEntity.order(created_at: :desc)
        scope = apply_status_filter(scope)
        scope = apply_search_filter(scope, %w[entity_name entity_id company_uuid])
        render json: { success: true, data: paginate_scope(scope) }
      end

      def show
        render json: { success: true, data: @entity.as_admin_json }
      end

      def approve
        render_approve!(@entity, :dlt_entity_updated)
      end

      def reject
        render_reject!(@entity, :dlt_entity_updated)
      end

      # GET /api/internal/dlt_entities/:id/documents/:document_id
      # Streams an ActiveStorage attachment (same stand-in for rails_blob_url
      # as Api::AttachmentsController#download).
      def download_document
        attachment = @entity.documents.attachments.find_by(id: params[:document_id])
        unless attachment&.blob
          return render json: { success: false, error: { message: "document not found" } }, status: :not_found
        end

        disposition = params[:disposition].to_s == "attachment" ? "attachment" : "inline"
        send_data attachment.download,
                  filename: attachment.filename.to_s,
                  type: attachment.content_type,
                  disposition: disposition
      end

      private

      def set_entity
        @entity = ::Broadcasting::DltEntity.find(params[:id])
      end
    end
  end
end
