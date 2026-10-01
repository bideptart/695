Rails.application.config.middleware.insert_before 0, Rack::Cors do
  # Public web-widget endpoints (Api::WebhooksController#web_widget_config
  # and its siblings -- see config/routes.rb's "webhooks/web-widget/:website_token"
  # block, and that controller's own header comment) are fetched directly
  # from whatever third-party site embeds the widget (see frontend's
  # src/sdk/index.js#run -- the fetch that was failing here with a CORS
  # error), so there's no fixed origin to allow the way there is for the
  # authenticated dashboard below: any customer's domain, or a sandbox like
  # CodePen while testing a snippet, has to be able to reach this. These
  # actions are deliberately NOT under ApplicationController's bearer-token
  # auth and carry no cookies/session of their own (same header comment,
  # "not by an authenticated ... user") -- they're scoped instead by the
  # website_token/HMAC in the request itself -- so opening their origin
  # doesn't expose any credentialed session the way it would below.
  #
  # This block must stay ahead of the general "/api/*" one: Rack::Cors
  # matches a request against each configured resource in definition
  # order and stops at the first match, so the broad pattern below would
  # otherwise shadow this more specific one.
  allow do
    origins "*"
    resource "/api/webhooks/web-widget/*", headers: :any, methods: %i[get post options]
  end

  allow do
    origins ENV.fetch("CORS_ALLOWED_ORIGINS", "").split(",").presence || "*"
    resource "/api/*", headers: :any, methods: %i[get post put patch delete options]
  end
end
