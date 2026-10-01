# New model -- one SlaSession per conversation-with-an-sla-policy (unique
# index on conversation_id), created by
# Conversation#handle_sla_policy_assignment the moment a conversation's
# sla_policy_id is set (mirrors Chatwoot's real trigger/callback name and
# timing) and finalized by Conversation#finalize_sla_session_on_resolve
# when the owning conversation resolves. `session_status` starts
# "active", flips to "active_with_breaches" the first time
# `bin/rails sla:evaluate` (lib/tasks/sla.rake) logs a breach against it,
# and is finalized on resolve to "fulfilled" (no breaches ever logged) or
# "missed" (had at least one) -- see #finalize!.
class SlaSession < ApplicationRecord
  self.table_name = "sla_sessions"

  SESSION_STATUSES = { active: "active", active_with_breaches: "active_with_breaches", fulfilled: "fulfilled", missed: "missed" }.freeze
  enum session_status: SESSION_STATUSES

  belongs_to :conversation
  belongs_to :sla_policy
  has_many :sla_metric_logs, dependent: :destroy

  validates :company_uuid, presence: true
  validates :conversation_id, presence: true, uniqueness: true

  before_validation :set_company_uuid

  # Called from Conversation#finalize_sla_session_on_resolve (an
  # after_commit hook -- see that model's comment for why finalization
  # lives there rather than in the rake sweep) and, as a safety net, from
  # sla.rake's own sweep for any session whose conversation is already
  # resolved but wasn't finalized this way. Idempotent: a session already
  # finalized (fulfilled/missed) is left alone, so a conversation that
  # resolves, reopens, and resolves again doesn't silently flip a
  # "missed" session back to "fulfilled".
  def finalize!
    return if fulfilled? || missed?

    update_column(:session_status, active_with_breaches? ? "missed" : "fulfilled")
  end

  private

  def set_company_uuid
    self.company_uuid ||= conversation&.company_uuid
  end
end
