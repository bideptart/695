Rails.application.configure do
  config.cache_classes = false
  config.eager_load = false
  config.consider_all_requests_local = true
  config.active_record.migration_error = :page_load
  config.log_level = :debug
  config.active_storage.service = :local

  # Allow ngrok tunnel hosts through Rails' HostAuthorization (Rails 6+
  # blocks any Host header not in config.hosts by default; ngrok's
  # subdomain changes each time it's restarted on the free tier, so this
  # allows any *.ngrok-free.app / *.ngrok.io / *.ngrok.app host rather
  # than hardcoding one run's random subdomain). Needed so Meta's webhook
  # POSTs (which arrive with the ngrok host in the Host header) aren't
  # rejected with ActionDispatch::HostAuthorization::DefaultResponseApp.
  config.hosts << /[a-z0-9-]+\.ngrok-free\.app/
  config.hosts << /[a-z0-9-]+\.ngrok\.io/
  config.hosts << /[a-z0-9-]+\.ngrok\.app/
end
