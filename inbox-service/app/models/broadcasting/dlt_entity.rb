# TRAI Principal Entity registration for Indian DLT SMS. Documents are the
# PDF proof uploaded with the submission (ActiveStorage). Status starts
# pending; platform admins approve/reject via admin-portal.
module Broadcasting
  class DltEntity < ApplicationRecord
    include Broadcasting::Approvable

    self.table_name = "dlt_entities"

    has_many :sms_sender_ids, class_name: "Broadcasting::SmsSenderId", dependent: :nullify
    has_many_attached :documents

    validates :company_uuid, presence: true
    validates :entity_name, presence: true, length: { maximum: 200 }
    validates :entity_id, presence: true, length: { maximum: 50 },
                          format: { with: /\A\d+\z/, message: "must be numeric" },
                          uniqueness: { scope: :company_uuid }
    validates :entity_type, presence: true

    def as_api_json
      as_json.merge(
        "registered_on" => created_at&.to_date&.iso8601,
        "documents" => documents.map { |doc|
          {
            "id" => doc.id,
            "filename" => doc.filename.to_s,
            "content_type" => doc.content_type,
            "byte_size" => doc.byte_size
          }
        }
      )
    end

    # Platform-admin payload — same fields; company_name is filled by
    # default-api when proxying the list.
    alias as_admin_json as_api_json
  end
end
