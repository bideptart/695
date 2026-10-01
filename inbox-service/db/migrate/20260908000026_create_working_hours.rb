# Trimmed from Floatchat-web-app's `working_hours` table (Chatwoot's
# per-inbox weekly schedule, backing the `OutOfOffisable` concern).
# `account_id` -> `company_uuid` (plan §1/§3, same substitution as every
# other table here). Columns otherwise match Chatwoot's real table
# exactly: `day_of_week` (0=Sunday..6=Saturday, matches Ruby's
# Date#wday), `closed_all_day`/`open_all_day` flags, and
# `open_hour`/`open_minutes`/`close_hour`/`close_minutes` as plain
# integers (no `time` column — Chatwoot stores hour/minute separately so
# a schedule can be compared against "now" in the inbox's own timezone
# without a spurious date component).
#
# One addition beyond Chatwoot: a unique index on (inbox_id,
# day_of_week). Chatwoot's own schema doesn't enforce this at the DB
# level, but `Inbox#create_default_working_hours` (see app/models/inbox.rb)
# always creates exactly one row per day, and `WorkingHour.today` assumes
# at most one match — the constraint just makes that assumption durable
# rather than relying on application code never creating a duplicate.
class CreateWorkingHours < ActiveRecord::Migration[7.1]
  def change
    create_table :working_hours do |t|
      t.string :company_uuid, null: false
      t.bigint :inbox_id, null: false
      t.integer :day_of_week, null: false, default: 0
      t.boolean :closed_all_day, null: false, default: false
      t.boolean :open_all_day, null: false, default: false
      t.integer :open_hour
      t.integer :open_minutes
      t.integer :close_hour
      t.integer :close_minutes
      t.timestamps
    end
    add_index :working_hours, %i[inbox_id day_of_week], unique: true, name: "idx_working_hours_on_inbox_and_day"
    add_index :working_hours, :company_uuid
    add_foreign_key :working_hours, :inboxes
  end
end
