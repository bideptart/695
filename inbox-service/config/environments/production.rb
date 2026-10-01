Rails.application.configure do
  # Explicit rather than relying on the framework default: this app has
  # no separate nginx/static-file sidecar in its Docker setup (Puma serves
  # directly), and it now has real files under public/ that must be
  # reachable (public/swagger/v1/swagger.yaml, public/api-docs/index.html
  # -- see config/routes.rb's /api-docs route and the API-docs section of
  # the README).
  config.public_file_server.enabled = true
  config.cache_classes = true
  config.eager_load = true
  config.consider_all_requests_local = false
  config.log_level = :info
  config.active_storage.service = :local

  # Puma serves directly with no sidecar to capture a log FILE and ship it
  # anywhere -- `docker logs`/`docker compose logs` only see stdout/stderr.
  # Dockerfile already sets RAILS_LOG_TO_STDOUT=true, but nothing read it
  # until now, so Rails was defaulting to log/production.log inside the
  # container instead -- explains "logs not printing" in prod.
  if ENV["RAILS_LOG_TO_STDOUT"].present?
    logger           = ActiveSupport::Logger.new($stdout)
    logger.formatter = config.log_formatter
    config.logger    = ActiveSupport::TaggedLogging.new(logger)
  end
end
