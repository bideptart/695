Rails.application.configure do
  config.cache_classes = true
  config.eager_load = false
  config.consider_all_requests_local = true
  config.active_storage.service = :local

  # Website-widget-consolidation Step 14 -- config/application.rb sets
  # ActiveJob's queue_adapter to :sidekiq globally (a real Sidekiq worker
  # process runs it everywhere else), but rspec-rails' `have_enqueued_job`
  # matcher (used by spec/jobs/captain_ai_reply_job_spec.rb to cover Step
  # 6's Scenario A/B trigger) needs the :test adapter to record enqueued
  # jobs in-memory instead of actually pushing them to Redis. Test-env-only
  # override -- development/production keep the real Sidekiq adapter.
  config.active_job.queue_adapter = :test
end
