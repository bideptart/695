# frozen_string_literal: true

# Supports the real contact-api integration (ContactApiService,
# InboundMessageBuilder). contact-api's own ContactAuth middleware
# hard-requires a tenant `db_name` header (it's a per-tenant Mongo
# database, not a shared one -- see ContactApiService's header comment)
# on every call, and inbound provider webhooks (Api::WebhooksController)
# run with NO bearer token / no `Current` at all -- there's no live
# request to pull db_name/an acting user from at that point.
#
# So both are captured once, at inbox-creation time, from the
# `Current` the *authenticated* create-inbox request actually had
# (Api::InboxesController#create), and read back off the inbox itself
# by every later, unauthenticated inbound webhook for that inbox.
# `created_by_user_uuid` is the "system actor" recorded on any contact
# contact-api auto-creates from that inbox's inbound messages -- same
# trust-as-given convention already used for `assignee_uuid`/
# `contact_uuid` elsewhere in this app (plan §3a), not a real FK.
class AddDbNameAndCreatedByToInboxes < ActiveRecord::Migration[7.1]
  def change
    add_column :inboxes, :db_name, :string
    add_column :inboxes, :created_by_user_uuid, :string
  end
end
