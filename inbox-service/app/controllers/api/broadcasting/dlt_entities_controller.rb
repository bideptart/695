module Api
  module Broadcasting
    # DLT Principal Entity registration — list / create / destroy. Approve/
    # reject were removed from here (rcs-sender-super-admin-only.md) --
    # platform review is the ONLY path now, via Api::Internal::
    # DltEntitiesController + admin-portal.
    class DltEntitiesController < Api::Broadcasting::BaseController
      before_action :set_dlt_entity, only: %i[show destroy]

      def index
        entities = ::Broadcasting::DltEntity.where(company_scope).order(created_at: :desc)
        render_success(entities.map(&:as_api_json))
      end

      def show
        render_success @dlt_entity.as_api_json
      end

      def create
        entity = ::Broadcasting::DltEntity.new(
          dlt_entity_params.except(:documents).merge(
            company_uuid: Current.company_uuid,
            submitted_by_user_uuid: Current.user_uuid,
            status: "pending"
          )
        )
        entity.save!
        attach_documents(entity)
        EventPublisher.dlt_entity_updated(entity)
        render_success entity.as_api_json, status: :created
      end

      def destroy
        @dlt_entity.destroy!
        head :no_content
      end

      private

      def set_dlt_entity
        @dlt_entity = ::Broadcasting::DltEntity.where(company_scope).find(params[:id])
      end

      def dlt_entity_params
        params.require(:dlt_entity).permit(:entity_name, :entity_id, :entity_type, documents: [])
      end

      def attach_documents(entity)
        files = Array(params.dig(:dlt_entity, :documents)).compact
        return if files.blank?

        files.each do |file|
          next unless file.respond_to?(:tempfile)

          entity.documents.attach(
            io: file.tempfile,
            filename: file.original_filename,
            content_type: file.content_type
          )
        end
      end
    end
  end
end
