# frozen_string_literal: true

ENV["RAILS_ENV"] ||= "test"
require File.expand_path("../config/environment", __dir__)
abort("The Rails environment is running in production mode!") if Rails.env.production?
require "rspec/rails"
require "factory_bot_rails"

begin
  ActiveRecord::Migration.maintain_test_schema!
rescue ActiveRecord::PendingMigrationError => e
  abort e.to_s.strip
end

RSpec.configure do |config|
  # No spec/fixtures directory -- every spec below builds its own records
  # directly (Channel::WebWidget.create!, Inbox.create!, ...), so there's
  # nothing to point fixture_path(s) at. (First cut of this file set the
  # now-removed rspec-rails <6 `fixture_path=` API, which doesn't exist on
  # the rspec-rails 8.x this app's Gemfile.lock actually resolved --
  # caught by actually running `bundle exec rspec`, not just `ruby -c`.)
  #
  # Real DB-backed specs, not stubbed models -- this whole feature (Step
  # 2-13) was verified against a real Postgres instance for the same
  # reason: the bugs found this session (the resolve-activity cascade,
  # the idempotency race, the identity-token key mismatch) only show up
  # against real ActiveRecord callbacks/DB constraints, not mocks.
  config.use_transactional_fixtures = true
  config.infer_spec_type_from_file_location!
  config.filter_rails_from_backtrace!
  config.include FactoryBot::Syntax::Methods
end
