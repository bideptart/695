# New table -- see SlaMetricLog's header comment for the sla_session_id
# (vs. conversation_id) FK choice writeup and the dropped
# notify-assignee-and-admins side effect.
class CreateSlaMetricLogs < ActiveRecord::Migration[7.1]
  def change
    create_table :sla_metric_logs do |t|
      t.string :company_uuid, null: false
      t.bigint :sla_session_id, null: false
      t.string :metric_type, null: false
      t.timestamps
    end
    add_index :sla_metric_logs, :sla_session_id
    add_index :sla_metric_logs, :company_uuid
    add_index :sla_metric_logs, %i[sla_session_id metric_type], name: "idx_sla_metric_logs_on_session_and_type"
    add_foreign_key :sla_metric_logs, :sla_sessions
  end
end
