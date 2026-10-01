# frozen_string_literal: true

# Rails' own ActiveRecord::Migration::CheckPending middleware (wired in via
# config.active_record.migration_error = :page_load in
# config/environments/development.rb) raises
# ActiveRecord::PendingMigrationError on *every* request while migrations
# are outstanding, and Rails renders its HTML "Migrations are pending"
# debug page for it. Since this is an api_only app with no views, the
# frontend gets that raw HTML back instead of JSON, and every inbox-api
# call in the dashboard breaks (blank panels, unhandled errors) instead of
# failing gracefully.
#
# This middleware sits in front of CheckPending (see the
# config.middleware.insert_before call in
# config/initializers/pending_migration_middleware.rb) and turns that one
# specific error into a clean JSON 503 the frontend can recognize by shape
# (`error.code == "maintenance"`) and show a "System Maintenance" screen
# for — see frontend/src/services/api/inbox-axios.tsx and
# frontend/src/components/custom/inbox-api-maintenance-gate.tsx.
class PendingMigrationJsonMiddleware
  def initialize(app)
    @app = app
  end

  def call(env)
    @app.call(env)
  rescue ActiveRecord::PendingMigrationError
    body = {
      success: false,
      error: {
        code: "maintenance",
        message: "The service is being updated and will be back online shortly. " \
                  "Please try again in a moment.",
      },
    }.to_json

    [503, { "Content-Type" => "application/json; charset=utf-8" }, [body]]
  end
end
