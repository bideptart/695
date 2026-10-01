# New model -- one row per SLA breach event (Chatwoot's real concept,
# trimmed here to just "record that a breach happened", see below).
#
# References the SlaSession rather than the Conversation directly: this
# schema's `sla_sessions` table is the per-conversation SLA tracking
# state (which policy applies, session_status), so a breach log naturally
# hangs off the session that actually breached -- the session already
# carries `conversation_id`/`sla_policy_id`/`company_uuid` for anything
# that needs to join back out to those, so duplicating conversation_id
# here would just be redundant. This also matches how `bin/rails
# sla:evaluate` (lib/tasks/sla.rake) is structured: it sweeps SlaSession
# rows (only conversations that actually have an SLA policy tracked),
# not every Conversation in the company.
#
# Chatwoot's real breach handling also notifies the assignee + account
# admins, fired from this same model's own `after_create_commit`
# (SlaMetricLog#create_notifications there) -- now ported below via
# EventPublisher.notify_sla_missed, since this service has a notifications
# concept of its own (see that method's own comment on why the admin half
# is still dropped -- no local Users/roles table, same as
# Inbox#assignable_agent_uuids).
class SlaMetricLog < ApplicationRecord
  self.table_name = "sla_metric_logs"

  METRIC_TYPES = { frt: "frt", nrt: "nrt", rt: "rt" }.freeze
  enum metric_type: METRIC_TYPES

  belongs_to :sla_session

  validates :company_uuid, presence: true
  validates :metric_type, presence: true

  before_validation :set_company_uuid
  after_create_commit :notify_assignee_of_breach

  private

  def notify_assignee_of_breach
    EventPublisher.notify_sla_missed(self)
  end

  def set_company_uuid
    self.company_uuid ||= sla_session&.company_uuid
  end
end
