require 'sidekiq/web'
# Rack::Session::Cookie lives in the rack-session gem -- it's in the
# bundle (a transitive dependency of actionpack, per Gemfile.lock) but
# never auto-required: this api_only app (config.api_only = true) never
# configures a session_store, which is the only thing that would
# normally trigger Rails/Rack to load it, and Bundler.require only
# auto-requires gems listed directly in the Gemfile, not a dependency's
# own transitive dependencies. Without this, `Rack::Session::Cookie`
# below raises "uninitialized constant Rack::Session" -- hit for real
# running `bin/rails routes`/booting Sidekiq (which loads this same
# routes.rb via config/environment.rb) locally, since only Ruby actually
# loading this file surfaces a missing require, not `ruby -c`.
require 'rack/session/cookie'

# Sidekiq::Web needs `env['rack.session']` for its CSRF protection, which
# this app never loads app-wide -- config.api_only = true
# (config/application.rb) drops ActionDispatch::Session::CookieStore (and
# ActionDispatch::Cookies/Flash) from the middleware stack entirely, so
# opening /sidekiq crashed with "Sidekiq::Web needs a valid Rack session
# for CSRF protection" the moment this was mounted. Fixed by wrapping just
# this mount in its own Rack::Builder with a session middleware, rather
# than turning on session/cookie support for the whole api_only app --
# this stays a one-off admin dashboard, not something the rest of the API
# should carry cookie-session machinery for.
#
# HTTP Basic auth in front of it, gated by SIDEKIQ_WEB_USERNAME/PASSWORD
# (documented in .env.example as "left blank, the dashboard is
# unreachable rather than open (fail-closed)") -- that guard was
# documented but never actually wired up here (the mount had no auth of
# any kind); added alongside the session fix so this doesn't go from
# "crashes" straight to "works, unauthenticated" in production.
# ActiveSupport::SecurityUtils.secure_compare avoids a timing side
# channel; with either var unset, the authenticator always returns false,
# matching the documented fail-closed behavior exactly.
sidekiq_web_app = Rack::Builder.new do
  use Rack::Session::Cookie,
      secret: Rails.application.secret_key_base,
      same_site: true,
      max_age: 86_400

  use Rack::Auth::Basic, "Sidekiq" do |username, password|
    expected_username = ENV["SIDEKIQ_WEB_USERNAME"]
    expected_password = ENV["SIDEKIQ_WEB_PASSWORD"]
    next false if expected_username.blank? || expected_password.blank?

    ActiveSupport::SecurityUtils.secure_compare(username, expected_username) &
      ActiveSupport::SecurityUtils.secure_compare(password, expected_password)
  end

  run Sidekiq::Web
end

Rails.application.routes.draw do
  mount sidekiq_web_app => '/sidekiq'

  get "/health", to: proc { [200, {}, [{ status: "ok", service: "inbox-api" }.to_json]] }

  # API docs — hand-authored OpenAPI 3.0 spec (`public/swagger/v1/swagger.yaml`,
  # served as a plain static file by Rails' own static-file middleware — no
  # rswag/swagger-ui-express gem added, since neither could be verified to
  # actually install/boot in the environment this was built in). Mirrors
  # default-api's own `/api-docs` (swagger-ui-express) path/convention.
  get "/api-docs", to: proc {
    [200, { "Content-Type" => "text/html" }, [File.read(Rails.root.join("public/api-docs/index.html"))]]
  }

  namespace :api, path: "api" do
    resources :inboxes, only: %i[index show create update destroy] do
      member do
        post :regenerate_token
        get :weekly_schedule
        # Phase 7, task #4 — WhatsApp template sync scaffold.
        post :sync_whatsapp_templates
        # Phase 7, task #7 — inbox avatar (three verbs, one path).
        get "avatar", action: :avatar
        post "avatar", action: :upload_avatar
        delete "avatar", action: :destroy_avatar
        # Facebook/Instagram inbox settings-page build — Settings tab's
        # "Reconnect" action (see Api::InboxesController's own header
        # comments on these two actions).
        post :reauthorize_facebook
        post :reauthorize_instagram
        # RCS Sender registration wizard build — Step 3 (see
        # Api::InboxesController#submit_rcs_sender's own header comment).
        # Approval (was: approve_rcs_sender/reject_rcs_sender, a lightweight
        # company-admin action) moved to the platform Super Admin review
        # queue only -- see Api::Internal::RcsSendersController below,
        # under the internal namespace, and admin-portal's "RCS Senders"
        # page (rcs-sender-super-admin-only.md).
        post :submit_rcs_sender
        # Direct upload for Step 2's Logo/Banner fields (see
        # Api::InboxesController#upload_logo_image's own header comment
        # for why these are authenticated while the actual public *read*
        # of the uploaded image is a separate route below, unauthenticated).
        post "logo_image", action: :upload_logo_image
        delete "logo_image", action: :destroy_logo_image
        post "banner_image", action: :upload_banner_image
        delete "banner_image", action: :destroy_banner_image
      end

      collection do
        # Phase 7, task #4 — WhatsApp Embedded Signup scaffold. Collection-
        # level: no inbox exists yet at this point (see the controller
        # action's header comment). #whatsapp_embedded_signup_status is
        # the "is this even configured on this server" gate the frontend
        # calls before it ever shows the "Connect to Meta" button — added
        # alongside the exchange endpoint itself, which was previously the
        # only one of the two actually routed (a real gap: the frontend's
        # WhatsappEmbeddedStep has called this since it was written, so it
        # was 404ing, not "not configured").
        get  :whatsapp_embedded_signup_status
        post :whatsapp_embedded_signup
        # WhatsApp via Infobip — same "is this configured on the server"
        # gate as Embedded Signup above, keyed off INFOBIP_BASE_URL/
        # INFOBIP_API_KEY instead of the Meta App vars (see
        # Api::InboxesController#whatsapp_infobip_status). Channel::
        # WhatsappInfobip is provisioned from these two server-side env
        # vars only — see #create_channel! below. Channel::RcsInfobip now
        # reads the same two env vars too (see #rcs_infobip_status right
        # below, and rcs-sender-registration-approval-build.md's
        # follow-up section) — no longer manual base_url/api_key entry
        # per inbox.
        get  :whatsapp_infobip_status
        # Agent-initiated "New message": which inboxes can reach a given contact.
        get  :contactable
        get  :rcs_infobip_status
      end

      scope module: :inboxes do
        # Api::Inboxes::MembersController#update/#destroy never read
        # params[:id] -- they replace/prune the inbox's FULL membership
        # list from params[:user_uuids] alone (see that controller's own
        # header comment). A plain `resources :members` nested resource
        # would put #update/#destroy on member routes requiring a
        # (pointless, ignored) :id segment
        # (PUT/DELETE .../members/:id), so this uses collection routes
        # instead -- PUT/PATCH/DELETE .../members, no :id -- matching the
        # controller's actual (id-less) signature and Floatchat-web-app's
        # own InboxMembersController routing shape.
        resources :members, only: %i[index create] do
          collection do
            put :update
            patch :update
            delete :destroy
          end
        end
      end
    end

    resources :conversations, only: %i[index show create destroy] do
      collection do
        post :filter
        get :search_messages
      end

      member do
        patch :status, action: :update_status
        patch :priority, action: :toggle_priority
        patch :sla_policy, action: :update_sla_policy
        post "labels/:label_id", action: :add_label, as: :add_label
        delete "labels/:label_id", action: :remove_label, as: :remove_label
        post :update_last_seen
        post :unread
        post :mute
        post :unmute
        post :custom_attributes
        post :toggle_typing_status
      end

      scope module: :conversations do
        resources :messages, only: %i[index create update destroy] do
          member do
            post :retry
            post :translate
          end
        end
        resources :assignments, only: %i[create]
        resource :participants, only: %i[show create update destroy]
        # Phase 7, task #8 — macro execution, conversation-scoped (see
        # Api::Conversations::MacrosController's header comment for why
        # this is nested here while Macro CRUD itself stays flat).
        resources :macros, only: [] do
          member { post :execute }
        end
      end
    end

    # Facebook Page connect (login-with-Facebook -> page list -> pick one)
    # for the "Add Inbox > Facebook" wizard step -- see
    # Api::FacebookPagesController and FacebookPagesLookupService.
    get  "facebook_pages/status", to: "facebook_pages#status"
    post "facebook_pages", to: "facebook_pages#create"

    # Instagram Business Login (login-with-Instagram -> exchange
    # authorization code -> get profile + long-lived token) for the
    # "Add Inbox > Instagram" wizard step -- see
    # Api::InstagramAuthController and InstagramLoginService.
    # instagram-channel-build-plan.md, Phase 2.
    get  "instagram_auth/status", to: "instagram_auth#status"
    post "instagram_auth", to: "instagram_auth#create"

    # Email channel OAuth connect (sign-in-with-Google/Microsoft ->
    # exchange authorization code -> profile + IMAP/SMTP-capable tokens)
    # for the "Add Inbox > Email" wizard step's Google/Microsoft provider
    # cards -- see Api::GoogleAuthController/Api::MicrosoftAuthController
    # and GoogleEmailLoginService/MicrosoftEmailLoginService. Same
    # status-gate + exchange-endpoint split as facebook_pages/
    # instagram_auth above.
    get  "google_auth/status", to: "google_auth#status"
    post "google_auth", to: "google_auth#create"
    get  "microsoft_auth/status", to: "microsoft_auth#status"
    # Whether message translation is available (Google key or OpenAI key).
    get  "translation/status", to: "translations#status"
    post "microsoft_auth", to: "microsoft_auth#create"

    resources :teams, only: %i[index show create update destroy] do
      scope module: :teams do
        # Same id-less collection-route shape as the inboxes members
        # block above, for the same reason -- Api::Teams::MembersController
        # #update/#destroy operate on the whole team (params[:team_id]),
        # never params[:id]. See that controller's header comment and
        # spec/requests/api/teams/members_spec.rb, which drives these
        # exact PUT/DELETE .../members (no :id) calls end to end.
        resources :members, only: %i[index create] do
          collection do
            put :update
            patch :update
            delete :destroy
          end
        end
      end
    end

    # Captain<->inbox-api web-widget bridge: bootstraps a Website inbox for
    # a Captain widget with no browser session driving the request (see
    # Api::Internal::ProvisioningController's header comment for why this
    # can't be either of this service's other two auth tiers).
    namespace :internal do
      post "web-widget-inboxes", to: "provisioning#create_web_widget_inbox"
      post "contacts/purge_conversations", to: "contact_purge#purge_conversations"

      # SMPP Gateway management (smpp-gateway-management-implementation-plan.md)
      # -- platform-admin CRUD, reached only through default-api's thin
      # Admin::SmppGatewayController proxy (see
      # Api::Internal::SmppGatewaysController's header comment). `test`/
      # `status` are collection routes (no :id) since they don't operate
      # on a persisted row -- #test validates a not-yet-saved credential
      # set against smpp-gateway's own POST /test, #status reads
      # smpp-gateway's live GET /status.
      resources :smpp_gateways, only: %i[index show create update destroy] do
        collection do
          post :test
          get :status
        end
      end

      # Platform-admin SMS compliance review (DLT / sender IDs / templates).
      # Cross-company; proxied by default-api Admin::SmsComplianceController.
      resources :dlt_entities, only: %i[index show] do
        member do
          post :approve
          post :reject
          get "documents/:document_id", action: :download_document
        end
      end
      resources :sms_sender_ids, only: %i[index show] do
        member do
          post :approve
          post :reject
        end
      end
      resources :sms_templates, only: %i[index show] do
        member do
          post :approve
          post :reject
        end
      end

      # Platform-admin RCS sender review (rcs-sender-super-admin-only.md).
      # Cross-company, same shape as the three compliance resources above;
      # proxied by default-api's Admin::RcsComplianceController. Approve
      # actually calls Infobip (InfobipRcsSenderRegistrationService) --
      # see Api::Internal::RcsSendersController's own header comment.
      resources :rcs_senders, only: %i[index show] do
        member do
          post :approve
          post :reject
        end
      end

      # GET /api/internal/smpp/gateway/config -- the boot-time config pull
      # mcm-repos/smpp-gateway's own src/services/chatwoot.js makes
      # (CHATWOOT_CONFIG_URL). Deliberately its own controller/auth tier,
      # not nested under the smpp_gateways resource above -- see
      # Api::Internal::SmppGatewayConfigsController's header comment for
      # why (bare Api-Access-Token header, not the Bearer-token
      # InternalServiceAuthenticatable tier every other route in this
      # namespace uses).
      get "smpp/gateway/config", to: "smpp_gateway_configs#index"
    end

    post "bulk_actions", to: "bulk_actions#create"

    # Broadcasting > RCS > Templates (flat Api::RcsTemplatesController).
    resources :rcs_templates, only: %i[index show create update destroy] do
      collection do
        get :brands
      end
    end
    post "rcs_template_media", to: "rcs_template_media#create"

    # Broadcasting namespace — WhatsApp + SMS under /api/broadcasting/*
    # (Api::Broadcasting::*). RCS / Email stay flat for now.
    namespace :broadcasting do
      resources :whatsapp_templates, path: "whatsapp-templates", only: %i[index show create update destroy] do
        collection do
          get :channels
          post :sync
        end
        member do
          post :submit
        end
      end

      resources :whatsapp_campaigns, path: "whatsapp-campaigns", only: %i[index show create update destroy] do
        collection do
          get :stats
          get :channels
          get :templates
        end
        member do
          post :send_campaign, path: "send"
          post :cancel
          post :pause
          post :resume
          get :recipients
        end
      end

      # SMS — DLT / sender IDs / templates / campaigns. Send via smpp-gateway;
      # DLRs on webhooks/smpp_gateway. Contact groups stay on contact-api.
      # Approve/reject were removed from here (rcs-sender-super-admin-only.md)
      # -- tenants create/view/withdraw their own submissions; only the
      # platform Super Admin review queue (Api::Internal::* below,
      # admin-portal) can approve or reject one. The frontend already only
      # ever called the internal-namespace endpoints for this (see
      # frontend's compliance/registration-list.tsx: "Approve/reject lives
      # in admin-portal"), so this closes what had been a live,
      # unauthenticated self-approval gap rather than changing any real
      # user-facing behavior.
      resources :dlt_entities, only: %i[index show create destroy]
      resources :sms_sender_ids, only: %i[index show create destroy]
      resources :sms_templates, only: %i[index show create update destroy]
      resources :sms_campaigns, only: %i[index show create update destroy] do
        collection do
          get :stats
        end
        member do
          post :send_campaign
          post :cancel
          post :pause
          post :resume
          get :recipients
        end
      end
      resources :sms_scheduled_campaigns, only: %i[index show]
    end

    # RCS Broadcasting — flat Api::RcsCampaignsController.
    resources :rcs_campaigns, only: %i[index show create update destroy] do
      collection do
        get :stats
        get :dashboard
      end
      member do
        post :cancel
        post :pause
        post :resume
        get :recipients
      end
    end

    # Cascade Broadcasting — flat Api::CascadeCampaignsController.
    resources :cascade_campaigns, only: %i[index show create update destroy] do
      member do
        post :start
        post :cancel
        post :pause
        post :resume
        get :recipients
        get :recipient_preview
      end
    end

    resources :contact_groups, only: %i[index show create update destroy] do
      member do
        get :members
        post :import_members
        post :create_member
      end
      resources :members, only: %i[update destroy], controller: "contact_group_members"
    end

    # Broadcasting > Email campaigns — flat Api::EmailCampaignsController.
    resources :email_campaigns, only: %i[index show create update destroy] do
      member do
        post :send_campaign
        post :reschedule
        post :pause
        post :resume
        post :cancel
        get :recipients
      end
      collection do
        get :email_inboxes
      end
    end
    # Public unsubscribe link stamped into broadcast emails (token-gated).
    get "public/email_unsubscribe/:token", to: "public_email_unsubscribes#show", as: :public_email_unsubscribe
    post "public/email_unsubscribe/:token", to: "public_email_unsubscribes#create"

    resources :labels, only: %i[index create update destroy]
    resources :canned_responses, only: %i[index create update destroy]
    resources :custom_filters, path: "custom-filters", only: %i[index create update destroy]
    # Phase 7, task #8 — Macro CRUD (flat, matching custom_filters above).
    resources :macros, only: %i[index create update destroy]
    resources :sla_policies, path: "sla-policies", only: %i[index show create update destroy]

    # Phase 7, task #6 — outbound webhook configuration CRUD
    # (WebhookDeliveryService's targets). Explicitly NOT nested under
    # `webhooks` — see Api::WebhooksConfigController's header comment
    # for why this is a deliberately distinct path/controller from the
    # inbound-provider `webhooks/...` routes below.
    resources :webhook_configs, controller: "webhooks_config", path: "webhook-configs", only: %i[index create update destroy]
    get "attachments/:id/download", to: "attachments#download", as: :attachment_download
    # Phase 0 (media-messages-handling-plan.md) — unauthenticated, signed-
    # token download for outbound media sends: a provider (Meta/Telegram/
    # Twilio/Bandwidth/Infobip) fetching this server-to-server has no
    # bearer token, so it can't use attachment_download above. See
    # Api::PublicAttachmentsController's header comment.
    get "public/attachments/:token", to: "public_attachments#show", as: :public_attachment
    # RCS Sender wizard's Logo/Banner fields — same unauthenticated-by-
    # design shape as public/attachments above, just a non-expiring
    # token (see Api::PublicRcsSenderImagesController's own header
    # comment for why that differs from the attachment one).
    get "public/rcs_sender_images/:token", to: "public_rcs_sender_images#show", as: :public_rcs_sender_image
    # RCS Template Rich Card/Carousel media -- same unauthenticated,
    # non-expiring-token shape as public/rcs_sender_images above (see
    # Api::PublicRcsTemplateMediaController's own header comment).
    get "public/rcs_template_media/:token", to: "public_rcs_template_media#show", as: :public_rcs_template_media
    post "presence/ping", to: "presence#ping"

    # Website-widget-consolidation Phase 1 — the native widget's public
    # config read (branding/business-hours-state/pre-chat/CSAT flags/
    # feature flags), modeled on captain-api's GET /public/inboxes/{id}
    # (see that router's own to_public_dict/_public_config) but shaped
    # around this app's own Inbox/Channel::WebWidget columns rather than
    # copying captain's JSON-blob config shape. GET on the SAME path
    # #web_widget already owns (POST) — no new namespace, same
    # website_token trust boundary as every other action here.
    get "webhooks/web-widget/:website_token", to: "webhooks#web_widget_config"
    post "webhooks/web-widget/:website_token", to: "webhooks#web_widget"
    # Website-widget-consolidation Phase 1 — Chatwoot "Identity
    # Validation" equivalent of captain-api's POST .../identity-token,
    # backed by this table's existing hmac_token/hmac_mandatory columns
    # (no new secret/mechanism — see Channel::WebWidget and
    # Api::WebhooksController#web_widget_identity_token's own header
    # comment). Powers the SDK's existing setUser() call.
    post "webhooks/web-widget/:website_token/identity-token", to: "webhooks#web_widget_identity_token"
    # Phase 7 follow-up — Chatwoot-parity contact bootstrap: the widget SDK
    # calls this once per browser session (before ever sending a message) to
    # get a contact_uuid to persist client-side and send with every message,
    # exactly like Chatwoot's own pubsub_token handshake. See
    # Api::WebhooksController#web_widget_contacts.
    post "webhooks/web-widget/:website_token/contacts", to: "webhooks#web_widget_contacts"
    # Captain<->inbox-api web-widget bridge: mirrors a Captain AI reply in
    # as a real outgoing Message (#web_widget_bot_reply), and lets
    # captain-api's own visitor-polling loop pick up anything that landed
    # on the inbox-api side of a migrated conversation -- a human agent's
    # reply from the standard Chat screen, or this same mirror
    # (#web_widget_poll). Same website_token trust boundary as every other
    # action on this controller -- see Api::WebhooksController#web_widget's
    # header comment.
    post "webhooks/web-widget/:website_token/bot-reply", to: "webhooks#web_widget_bot_reply"
    get  "webhooks/web-widget/:website_token/poll", to: "webhooks#web_widget_poll"
    # Public widget avatar -- see Api::WebhooksController#web_widget_avatar's
    # own header comment.
    get  "webhooks/web-widget/:website_token/avatar", to: "webhooks#web_widget_avatar"
    # Website-widget-consolidation Phase 1 follow-up -- visitor-triggered
    # end-conversation (see Api::WebhooksController#web_widget_end_conversation's
    # own header comment for why this is narrower than the agent-side
    # #update_status action it reuses the same status-change sequence from).
    post "webhooks/web-widget/:website_token/end-conversation", to: "webhooks#web_widget_end_conversation"
    # Typing indicator, contact -> agent direction (Api::WebhooksController
    # #web_widget_typing) -- see EventPublisher#contact_typing's own comment.
    post "webhooks/web-widget/:website_token/typing", to: "webhooks#web_widget_typing"
    # Custom-action widget submission (a content_type: "widget" message's own
    # form submit / call_tool button) -- see Api::WebhooksController
    # #web_widget_submit_template's own header comment.
    post "webhooks/web-widget/:website_token/submissions", to: "webhooks#web_widget_submit_template"
    post "webhooks/email/:email", to: "webhooks#email"
    post "webhooks/api/:identifier", to: "webhooks#api"

    # Phase 2 (plan §8/§9) — Meta's WhatsApp/Facebook/Instagram webhooks
    # share one App-level GET verification handshake plus a POST delivery
    # endpoint; Telegram has no App-level verification, so the bot token
    # itself is the URL secret. Facebook Page (Messenger) and Instagram
    # DMs each have their own dedicated controller -- see
    # Api::FacebookWebhookController's and Api::InstagramWebhookController's
    # header comments for why -- mirroring Floatchat-web-app's per-channel
    # webhook controller layout (e.g. Webhooks::InstagramController) since
    # inbox-api isn't on the facebook-messenger gem real Chatwoot mounts
    # Facebook's webhook server from. WhatsApp/Telegram stay on the shared
    # Api::WebhooksController below.
    get  "webhooks/whatsapp", to: "webhooks#whatsapp_verify"
    post "webhooks/whatsapp", to: "webhooks#whatsapp_receive"
    get  "webhooks/facebook", to: "facebook_webhook#verify"
    post "webhooks/facebook", to: "facebook_webhook#receive"
    get  "webhooks/instagram", to: "instagram_webhook#verify"
    post "webhooks/instagram", to: "instagram_webhook#receive"
    post "webhooks/telegram/:bot_token", to: "webhooks#telegram", as: :webhooks_telegram

    # Phase 3 (heavy-infra-out-of-scope pass) — Sms / TwilioSms /
    # WhatsappInfobip / RcsInfobip. Bandwidth (Channel::Sms) and Infobip
    # (WhatsappInfobip/RcsInfobip) identify the target channel from the
    # webhook payload itself (`to`/sender fields), same as Meta's
    # WhatsApp/Facebook/Instagram webhooks above; Twilio has no
    # equivalent shared-secret-in-payload identifier, so inbound lookups
    # by `To`/`MessagingServiceSid` are signature-verified
    # (`X-Twilio-Signature`) against the resolved channel's auth_token
    # before being trusted.
    post "webhooks/sms", to: "webhooks#sms"
    post "webhooks/twilio", to: "webhooks#twilio_receive"
    post "webhooks/twilio/status", to: "webhooks#twilio_status", as: :webhooks_twilio_status
    post "webhooks/whatsapp-infobip", to: "webhooks#whatsapp_infobip"
    # `as:` added so InfobipRcsWebhookSubscriptionService can build this
    # URL with Rails.application.routes.url_helpers (api_webhooks_rcs_infobip_url)
    # instead of hand-concatenating it -- same reason webhooks/twilio/status
    # and webhooks/telegram/:bot_token above already have one; this route
    # never needed a helper before because nothing else in the app built
    # this URL, only Infobip itself posted to it.
    post "webhooks/rcs-infobip", to: "webhooks#rcs_infobip", as: :webhooks_rcs_infobip

    # SMPP Gateway management (smpp-gateway-management-implementation-plan.md)
    # -- DLR/submit-outcome events from mcm-repos/smpp-gateway's own
    # src/services/outcome_reporter.js (CHATWOOT_WEBHOOK_URL). Own
    # standalone controller/auth, same shape as facebook_webhook/
    # instagram_webhook above -- see Api::SmppGatewayWebhookController's
    # header comment.
    post "webhooks/smpp_gateway", to: "smpp_gateway_webhook#events"

    # Same "not behind default-api bearer auth" tier as the webhooks
    # above, for the same reason: the caller is an end-customer, not an
    # authenticated agent. See Api::CsatResponsesController's header
    # comment for the real gap this leaves open (conversation_id is the
    # only lookup key) and the documented follow-up.
    post "conversations/:conversation_id/csat_response", to: "csat_responses#create"
  end
end
