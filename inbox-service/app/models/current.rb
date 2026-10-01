# ActiveSupport::CurrentAttributes replacement for Chatwoot's Current.user/
# Current.account (which pointed at Chatwoot's own Devise User/Account).
# inbox-api has neither — every request's identity comes from default-api's
# /v2/verify-token response (plan §3a), attached here for the duration of
# the request only.
class Current < ActiveSupport::CurrentAttributes
  attribute :company_uuid, :user_uuid, :site_uuid, :user_email, :user_name, :user_profile, :role, :db_name
  # `db_name` -- default-api's own IAuth interface (src/interfaces/IRequest.ts)
  # carries this alongside uuid/company_uuid/site_uuid, and default-api's own
  # ContactApiService.ts sends it as the `X-db-name` header on every contact-api
  # call -- so this assumes /v2/verify-token's response carries it too, the same
  # trust already placed in that response for every other field here. Needed to
  # call contact-api at all (see ContactApiService); persisted onto Inbox at
  # creation time (Api::InboxesController#create) since inbound webhooks run
  # with no `Current` -- see that migration's header comment.
end
