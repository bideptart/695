# Shared approve / reject lifecycle for DLT entities, sender IDs and SMS
# templates. Platform review (Api::Internal::* + admin-portal) is the
# ONLY way to call #approve!/#reject! now -- the tenant-facing controllers
# (Api::Broadcasting::*) no longer expose approve/reject member routes at
# all (rcs-sender-super-admin-only.md); tenants can still create/view/
# withdraw their own submissions, just never approve them.
module Broadcasting
  module Approvable
    extend ActiveSupport::Concern

    STATUSES = %w[pending approved rejected].freeze

    included do
      validates :status, inclusion: { in: STATUSES }

      scope :pending, -> { where(status: "pending") }
      scope :approved, -> { where(status: "approved") }
    end

    def approve!(reviewed_by_user_uuid:)
      update!(
        status: "approved",
        approved_at: Time.current,
        rejection_reason: nil,
        reviewed_by_user_uuid: reviewed_by_user_uuid
      )
    end

    def reject!(reason:, reviewed_by_user_uuid:)
      raise ArgumentError, "Rejection reason is required" if reason.blank?

      update!(
        status: "rejected",
        rejection_reason: reason,
        approved_at: nil,
        reviewed_by_user_uuid: reviewed_by_user_uuid
      )
    end
  end
end
