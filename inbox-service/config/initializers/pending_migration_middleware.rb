# frozen_string_literal: true

# Insert PendingMigrationJsonMiddleware (app/middleware/pending_migration_json_middleware.rb)
# in front of Rails' own ActiveRecord::Migration::CheckPending, so a pending
# migration returns a clean JSON 503 instead of an HTML debug page — see
# that file's header comment for the full "why".
#
# Explicitly `require`d rather than left to Zeitwerk autoloading:
# referencing an app/-autoloaded constant directly at the top level of a
# config/initializers/*.rb file raced Zeitwerk's own autoload registration
# in at least one real environment running this app (NameError:
# uninitialized constant PendingMigrationJsonMiddleware from `rails
# db:migrate`, even though the class and file both exist and are named
# correctly) -- a `require` sidesteps that entirely, since it doesn't
# depend on the autoloader having already registered this particular
# constant by the time this initializer runs.
require Rails.root.join("app/middleware/pending_migration_json_middleware")

# Only wired up when migration_error == :page_load (development, per
# config/environments/development.rb) — that's the only environment where
# Rails inserts CheckPending into the stack in the first place, so
# insert_before would raise "no such middleware" anywhere else.
#
# Explicit require: rake db:migrate boots the environment before Zeitwerk
# has eager-loaded app/middleware, so the constant isn't defined otherwise.
if Rails.application.config.active_record.migration_error == :page_load
  require Rails.root.join("app/middleware/pending_migration_json_middleware")

  Rails.application.config.middleware.insert_before(
    ActiveRecord::Migration::CheckPending,
    PendingMigrationJsonMiddleware
  )
end
