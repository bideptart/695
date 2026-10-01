# SMPP Gateway management (smpp-gateway-management-implementation-plan.md).
# Platform-wide, not tenant-scoped (plan §2 — deliberately no
# `company_uuid` here, unlike every Channel::* table in this app):
# `mcm-repos/smpp-gateway`'s own manager.js/config.js/internal.js have no
# tenant concept anywhere, admin-portal manages this the same way it
# already manages Carriers/Plans/Rates (global infra, not a company's own
# settings), and the task's own architecture diagram has no per-company
# branch. If that assumption ever turns out wrong, `company_uuid` is the
# column to add back — see the plan doc §2's own note on what that would
# change (scope+auth tier, not just this migration).
#
# Column shapes are reconstructed from mcm-repos/smpp-gateway's own
# client code (manager.js#applyConfig reads exactly `id/host/port/
# systemId/password/systemType/bindType/enabled`) and this project's
# floatchat-feature-inventory.md ("weighted-random gateway picker,
# traffic-percentage rebalancer"), NOT confirmed against the real
# Floatchat-web-app `SmppGateway` Ruby model (not present in this
# workspace — see the plan doc §0). `weight`/`traffic_percentage`/
# `window_size` names should be treated as best-effort until that source
# is checked directly.
class CreateSmppGateways < ActiveRecord::Migration[7.1]
  def change
    create_table :smpp_gateways do |t|
      t.string :name, null: false

      # SMPP bind connection fields — smpp-gateway's manager.js restarts
      # a gateway's session iff one of these six changes
      # (connectionFieldsChanged), so these are exactly the columns that
      # matter for "does this gateway need to reconnect".
      t.string :host, null: false
      t.integer :port, null: false, default: 2775
      t.string :system_id, null: false
      t.string :password # encrypted at rest, see SmppGateway#encrypts below
      t.string :system_type, default: ""
      t.string :bind_type, null: false, default: "transceiver" # transceiver|transmitter|receiver

      t.boolean :enabled, null: false, default: true

      # Load-balancing (floatchat-feature-inventory.md: "weighted-random
      # gateway picker, traffic-percentage rebalancer") -- not yet read by
      # mcm-repos/smpp-gateway's own Node side (see its config.js comment
      # on window_size below), stored here so the columns exist once that
      # side is extended to actually consume them.
      t.integer :weight, default: 1
      t.decimal :traffic_percentage, precision: 5, scale: 2

      # Named explicitly, as a real (if not-yet-consumed) field, in
      # mcm-repos/smpp-gateway's own src/config.js comment: "that would
      # key off each SmppGateway's own window_size, which the Node
      # service doesn't read anywhere today."
      t.integer :window_size

      # Sync observability -- config-push to smpp-gateway (see
      # SmppGatewayConfigPushService) can fail independently of this row
      # saving; these three surface that to admin-portal instead of a
      # create/update silently claiming "live" when nothing actually
      # bound. New in this build, not from any reference.
      t.string :sync_status, null: false, default: "pending" # pending|synced|failed
      t.datetime :last_synced_at
      t.text :last_sync_error

      t.timestamps
    end

    add_index :smpp_gateways, :name, unique: true
  end
end
