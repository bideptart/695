# Platform-wide SMPP gateway configuration (smpp-gateway-management-
# implementation-plan.md). NOT a Channel::* model -- it isn't attached
# to any Inbox, and it has no `company_uuid` (plan §2: this is one
# shared pool of upstream SMPP binds the whole platform's bulk-SMS
# sending draws from, managed by a platform admin via admin-portal ->
# default-api's thin Admin::SmppGatewayController proxy ->
# Api::Internal::SmppGatewaysController below -- not something a
# tenant's own agents/admins ever see through the per-company
# ApplicationController auth tier).
#
# Every save/destroy pushes this row's config to mcm-repos/smpp-gateway
# (see SmppGatewayConfigPushService) so the actual SMPP bind stays in
# sync with what's persisted here -- see #sync_status/#last_synced_at/
# #last_sync_error below for how a failed push is surfaced rather than
# silently swallowed.
class SmppGateway < ApplicationRecord
  self.table_name = "smpp_gateways"

  # Same mechanism every other channel secret in this app already uses
  # (Channel::RcsInfobip#infobip_api_key, Channel::Email#imap_password) --
  # native Rails 7 ActiveRecord Encryption, unconditional (see
  # config/application.rb's own comment on why this app doesn't copy
  # Chatwoot's silent-plaintext-fallback footgun).
  encrypts :password

  BIND_TYPES = %w[transceiver transmitter receiver].freeze
  SYNC_STATUSES = %w[pending synced failed].freeze

  validates :name, presence: true, uniqueness: true
  validates :host, presence: true
  validates :port, presence: true, numericality: { only_integer: true, greater_than: 0, less_than_or_equal_to: 65_535 }
  validates :system_id, presence: true
  validates :bind_type, inclusion: { in: BIND_TYPES }
  validates :sync_status, inclusion: { in: SYNC_STATUSES }
  validates :weight, numericality: { only_integer: true, greater_than_or_equal_to: 0 }, allow_nil: true
  validates :traffic_percentage, numericality: { greater_than_or_equal_to: 0, less_than_or_equal_to: 100 }, allow_nil: true

  # The six fields mcm-repos/smpp-gateway's own manager.js#applyConfig
  # checks (connectionFieldsChanged) before deciding whether a save needs
  # to restart the live SMPP bind, vs. just updating in-memory config.
  CONNECTION_FIELDS = %w[host port system_id password bind_type system_type].freeze

  def connection_fields_changed?
    (CONNECTION_FIELDS & saved_changes.keys).any?
  end

  # Shape mcm-repos/smpp-gateway's manager.js#applyConfig actually reads
  # (camelCase -- it's a Node client). Used both for the real-time push
  # (SmppGatewayConfigPushService) and the boot-time pull
  # (Api::Internal::SmppGatewayConfigsController#index) so the two paths
  # can never drift into sending a different shape.
  def gateway_config_payload
    {
      id: id.to_s,
      host: host,
      port: port,
      systemId: system_id,
      password: password,
      systemType: system_type.to_s,
      bindType: bind_type,
      enabled: enabled,
    }
  end

  # Never echoed back to admin-portal (plan §10) -- callers get
  # `password_set` instead, same write-only convention already used for
  # Channel::RcsInfobip's Infobip API key.
  def as_admin_json(runtime_state: nil)
    {
      id: id,
      name: name,
      host: host,
      port: port,
      system_id: system_id,
      password_set: password.present?,
      system_type: system_type,
      bind_type: bind_type,
      enabled: enabled,
      weight: weight,
      traffic_percentage: traffic_percentage,
      window_size: window_size,
      sync_status: sync_status,
      last_synced_at: last_synced_at,
      last_sync_error: last_sync_error,
      created_at: created_at,
      updated_at: updated_at,
      runtime_state: runtime_state,
    }.compact
  end

  def mark_synced!
    update_columns(sync_status: "synced", last_synced_at: Time.current, last_sync_error: nil)
  end

  def mark_sync_failed!(error_message)
    update_columns(sync_status: "failed", last_sync_error: error_message.to_s.truncate(2000))
  end
end
