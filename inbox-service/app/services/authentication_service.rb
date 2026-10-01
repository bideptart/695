# Forwards the caller's bearer token to default-api's already-working
# POST /api/socket-verify (routed by app.use("/api", authRoute) over
# authRoute.ts's "/socket-verify" -- the full "/api/socket-verify" is
# what's actually mounted, confirmed by probing it directly) and trusts
# what comes back -- no local User/Company table in inbox-api at all.
#
# This originally targeted a hypothetical POST /v2/verify-token, matching
# the pattern chat-api/contact-api's own AuthVerifier.ts calls -- but that
# route was never actually implemented on default-api (every call 404'd,
# so no authenticated inbox-api request could ever succeed). Switched to
# /socket-verify on the user's direction: it's the same real-time-socket
# auth check default-api's socket layer already relies on in production,
# already sits behind the full AuthMiddleware.ts (JWT verify + active-
# session/device + company plan-status checks), and is exactly what
# captain-api's own identity_service.py#identity_for_token already calls
# for this same "exchange a bearer token for {user_uuid, company_uuid}"
# need -- see that file's header comment. Reusing a route two other
# services already depend on beats standing up a new, untested one.
#
# Response shape (BaseController#sendSuccess wraps verifySocketToken's
# `{ message, user }` payload): `{ success, data: { message, result: {
# message, user: {...req.auth...} } } }` -- the user hash is
# AuthMiddleware.ts's full flattened `req.auth` (User columns, e.g.
# uuid/company_uuid/email/first_name/last_name/role/site_uuid, plus the
# Company columns it spreads in un-namespaced, e.g. db_name) rather than
# a purpose-built verify-token shape, hence reading `result["user"]`
# below instead of `result` directly.
class AuthenticationService
  class AuthenticationError < StandardError
    attr_reader :status
    def initialize(message, status: 401)
      super(message)
      @status = status
    end
  end

  def self.verify_token(bearer_token)
    raise AuthenticationError.new("Missing bearer token", status: 401) if bearer_token.blank?

    base_url = ENV.fetch("AUTHENTICATION_API_URL", nil)
    raise AuthenticationError.new("AUTHENTICATION_API_URL not configured", status: 500) if base_url.blank?

    connection = Faraday.new(url: base_url) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end

    response = connection.post("/api/socket-verify") do |req|
      req.headers["Authorization"] = "Bearer #{bearer_token}"
    end

    unless response.success?
      raise AuthenticationError.new(
        response.body.is_a?(Hash) ? response.body.dig("error", "message") || "Unauthorized" : "Unauthorized",
        status: response.status,
      )
    end

    result = response.body.is_a?(Hash) ? response.body.dig("data", "result", "user") : nil
    raise AuthenticationError.new("Unexpected socket-verify response shape", status: 502) if result.blank?
    raise AuthenticationError.new("You are not authorized to access this route", status: 401) if result["uuid"].blank? || result["company_uuid"].blank?

    result
  rescue Faraday::Error => e
    raise AuthenticationError.new("Authentication service error: #{e.message}", status: 502)
  end
end
