# Shared list / approve / reject for platform-admin SMS compliance
# (DLT entities, sender IDs, templates). Cross-company — no company_scope.
# Reached only through default-api's thin Admin::SmsComplianceController
# proxy (PRIVATE_CALL_SECRET), same hop as SmppGatewaysController.
module InternalSmsCompliance
  extend ActiveSupport::Concern

  included do
    include InternalServiceAuthenticatable
    rescue_from ActiveRecord::RecordNotFound, with: ->(e) {
      render json: { success: false, error: { message: e.message } }, status: :not_found
    }
  end

  private

  def internal_secret_env_var
    "PRIVATE_CALL_SECRET"
  end

  def paginate_scope(scope)
    page = [params[:page].to_i, 1].max
    limit = [[params[:limit].to_i, 1].max, 100].min
    limit = 25 if params[:limit].blank?
    total = scope.count
    rows = scope.offset((page - 1) * limit).limit(limit)
    {
      page: page,
      limit: limit,
      total: total,
      total_pages: [(total.to_f / limit).ceil, 1].max,
      rows: rows.map { |r| r.respond_to?(:as_admin_json) ? r.as_admin_json : r.as_api_json }
    }
  end

  def apply_status_filter(scope)
    status = params[:status].to_s.strip
    return scope if status.blank? || status == "all"

    scope.where(status: status)
  end

  def apply_search_filter(scope, columns)
    q = params[:q].to_s.strip.presence || params[:search].to_s.strip.presence
    return scope if q.blank?

    clauses = columns.map { |c| "#{c} ILIKE :q" }.join(" OR ")
    scope.where(clauses, q: "%#{q}%")
  end

  def reviewed_by_user_uuid
    params[:reviewed_by_user_uuid].presence || "admin-portal"
  end

  def render_approve!(record, publish_method)
    record.approve!(reviewed_by_user_uuid: reviewed_by_user_uuid)
    EventPublisher.public_send(publish_method, record)
    render json: { success: true, data: record.as_api_json }
  end

  def render_reject!(record, publish_method)
    reason = params[:rejection_reason].to_s.strip
    if reason.blank?
      return render json: { success: false, error: { message: "A rejection reason is required" } },
                    status: :unprocessable_entity
    end

    record.reject!(reason: reason, reviewed_by_user_uuid: reviewed_by_user_uuid)
    EventPublisher.public_send(publish_method, record)
    render json: { success: true, data: record.as_api_json }
  end
end
