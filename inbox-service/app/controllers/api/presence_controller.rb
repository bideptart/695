# No direct Chatwoot controller equivalent — Chatwoot's agent presence is
# driven implicitly by the ActionCable connection lifecycle
# (Rails::Cable::Connection#connect calling OnlineStatusTracker under the
# hood on every WS ping), not a REST endpoint. inbox-api has no
# ActionCable (see EventPublisher/PresenceTracker header comments), so
# presence needs an explicit endpoint instead; the frontend is expected to
# call this on the same heartbeat cadence Chatwoot's cable connection
# would. Feeds AgentAssignmentService's online-agent filter (gap-audit
# 1.2b).
class Api::PresenceController < Api::BaseController
  def ping
    PresenceTracker.ping(Current.company_uuid, Current.user_uuid)
    render_success(nil)
  end
end
