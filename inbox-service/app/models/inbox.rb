# Trimmed from Floatchat-web-app's app/models/inbox.rb. Columns match
# Chatwoot's real `inboxes` table (plan §1/§3): `account_id` ->
# `company_uuid`, `portal_id` dropped (Chatwoot's Help Center, out of
# scope). Concerns Chatwoot mixes in here — Reportable, Avatarable,
# AccountCacheRevalidator, Auditable::Inbox — are tied to features not in
# this scaffold (reporting events, ActiveStorage avatars, Redis account
# caching, the `audited` gem) and are deliberately not carried over; add
# them back deliberately if/when those features are actually needed here,
# rather than inheriting the coupling by default.
#
# `OutOfOffisable` (out-of-office auto-reply, gap-audit follow-up) IS
# ported, but inlined directly onto the model rather than kept as a
# separate concern module — same choice already made for
# AssignmentHandler/AutoAssignmentHandler logic living directly on
# Conversation in this codebase, rather than mirroring Chatwoot's
# concern-per-file layout.
class Inbox < ApplicationRecord
  self.table_name = "inboxes"

  # Chatwoot: OutOfOffisable::OFFISABLE_ATTRS — the per-day attributes
  # accepted when bulk-updating a week's working hours.
  OFFISABLE_ATTRS = %i[day_of_week closed_all_day open_all_day open_hour open_minutes close_hour close_minutes].freeze

  OUT_OF_OFFICE_MESSAGE_MAX_LENGTH = 10_000

  CHANNEL_TYPES = %w[
    Channel::WebWidget Channel::Email Channel::Api
    Channel::Whatsapp Channel::FacebookPage Channel::Instagram Channel::Telegram
    Channel::Sms Channel::TwilioSms Channel::WhatsappInfobip Channel::RcsInfobip
  ].freeze
  # Phase 4 channel types (plan §8) — still not backed by a table:
  # Channel::TwitterProfile Channel::Line Channel::Tiktok Channel::Voice

  # sla_policy_id: this inbox's default SLA policy (new column, SLA
  # follow-up task) -- a conversation created on this inbox without an
  # explicit sla_policy_id inherits it
  # (Conversation#set_default_sla_policy_from_inbox), matching Chatwoot's
  # real inbox-default-SLA-policy behavior. See the migration's header
  # comment for the full decision writeup.
  belongs_to :channel, polymorphic: true, dependent: :destroy
  belongs_to :sla_policy, optional: true
  has_many :conversations, dependent: :destroy_async
  has_many :contact_inboxes, dependent: :destroy_async
  has_many :messages, dependent: :destroy_async
  has_many :inbox_members, dependent: :destroy_async
  has_many :working_hours, dependent: :destroy_async

  # Phase 7, task #7 — inbox avatar. Same ActiveStorage mechanism
  # Attachment already uses (`has_one_attached`/`has_many_attached`,
  # config/storage.yml) — see that model's header comment for why
  # local-disk-only, no variants/thumbnails.
  has_one_attached :avatar

  # Chatwoot's real per-account logo/avatar limit isn't something this
  # build's author had on hand to confirm — 15MB is a reasonable,
  # documented judgment call (matching the spirit of
  # Attachment::MAX_FILE_UPLOAD_SIZE_MB's own "plain constant, no
  # GlobalConfigService" approach), not a ported Chatwoot value.
  AVATAR_MAX_SIZE_MB = 15
  AVATAR_CONTENT_TYPES = %w[image/jpeg image/png image/gif].freeze

  validates :name, presence: true
  validates :company_uuid, presence: true
  validates :channel_type, inclusion: { in: CHANNEL_TYPES }
  validates :uuid, presence: true, uniqueness: true
  validates :out_of_office_message, length: { maximum: OUT_OF_OFFICE_MESSAGE_MAX_LENGTH }, allow_blank: true
  validate :ensure_valid_max_assignment_limit
  validate :acceptable_avatar

  # `uuid` (distinct from the bigint `id`) is this table's public/external
  # identifier -- every other UUID-keyed model in this codebase generates
  # its own the same way (see Conversation#set_uuid), and the inboxes
  # table's `uuid` column is NOT NULL with a unique index but was never
  # actually populated anywhere: Api::InboxesController#create doesn't set
  # it and never permits a client-supplied one either, so every inbox
  # creation was failing with a NotNullViolation until this callback
  # existed to fill it in.
  before_validation :set_uuid, on: :create

  after_create :create_default_working_hours
  after_destroy :delete_round_robin_agents
  # Must run before the inboxes row is deleted -- see the method comment.
  before_destroy :purge_channel_dependents, prepend: true

  def inbox_type
    channel.try(:name) || channel_type.remove("Channel::")
  end

  # Phase 7, task #7 — same "own controller action instead of
  # rails_blob_url" pattern as Attachment#file_url (see that model's
  # header comment for why: this api_only app doesn't load the full
  # ActionController::Base stack ActiveStorage's own file-serving/
  # redirect controllers need).
  def avatar_url
    # Route helper name follows this repo's existing member-route
    # convention (`action_name` + singularized, namespaced resource
    # name — see e.g. `weekly_schedule_api_inbox_path` for
    # `member { get :weekly_schedule }`), NOT the explicit `as:`-named
    # style Attachment#file_url's `api_attachment_download_url` uses.
    avatar.attached? ? Rails.application.routes.url_helpers.avatar_api_inbox_url(id, host: ENV.fetch("FRONTEND_URL", "http://localhost:3002")) : ""
  end

  def web_widget?
    channel_type == "Channel::WebWidget"
  end

  # Website-widget-consolidation Phase B/C -- the ONE question the
  # generic Captain-AI trigger (Message#trigger_captain_ai_reply!) needs
  # answered, for ANY channel: does this inbox have a Captain assistant
  # attached. Deliberately NOT `if channel == WebWidget` anywhere --
  # this is the whole point of the relationship living on Inbox itself
  # rather than being inferred from channel type (see
  # captain_assistant_id's migration header comment for why this is a
  # plain bigint, not a real FK, and CaptainAiReplyJob for the consumer).
  def captain_assistant_id?
    captain_assistant_id.present?
  end
  alias captain_ai_enabled? captain_assistant_id?

  # Explicit per-channel-type allowlist of safe-to-expose `channel`
  # fields, merged onto #as_json below. Deliberately NOT a blanket
  # `include: :channel` -- several channel types have Rails-encrypted
  # secret columns (access_token/bot_token/api_key/infobip_api_key/
  # etc.) that Active Record Encryption decrypts transparently on
  # attribute read, so serializing the whole polymorphic association
  # would leak them in plaintext. Channel::WebWidget's own
  # `hmac_token` is likewise excluded here on purpose -- it's a
  # signing secret (see #regenerate_token above / the model's HMAC
  # validation), not something the embed snippet needs. Only
  # `website_token` (a public, non-secret identifier the embed
  # snippet's `websiteToken:` is built from -- see done-step.tsx) is
  # exposed. Returns nil for any channel type not explicitly handled
  # here, so adding a new channel type never accidentally exposes it.
  def channel_summary
    case channel
    when Channel::WebWidget
      # hmac_token: unlike other channel types' encrypted secret columns
      # (access_token/bot_token/api_key/infobip_api_key -- see this
      # method's class-level comment), this one is deliberately
      # included. It isn't a platform infra secret; it's the per-inbox
      # HMAC signing key Chatwoot's "Identity Validation" feature is
      # built on (mirrors website_token in that sense) -- the company
      # running THIS website widget needs to read it once to sign user
      # identity payloads on their own backend (see the inbox-settings
      # page's Configuration tab / #regenerate_token above). Every read
      # of it still goes through Inbox.where(company_scope), so it never
      # crosses a company boundary; it would only be a real problem to
      # expose if this were shared across tenants, which it isn't.
      # widget_position/widget_type/launcher_title: widget-appearance
      # columns added for the website-widget-consolidation Phase 1 public
      # config endpoint (Api::WebhooksController#web_widget_config) --
      # same "safe to expose, company already sees it in the settings
      # UI" category as widget_color/welcome_title above, not a secret
      # like hmac_token.
      channel.as_json(only: %i[website_url widget_color welcome_title welcome_tagline website_token
                                hmac_token pre_chat_form_enabled pre_chat_form_options hmac_mandatory
                                reply_time continuity_via_email allowed_domains feature_flags widget_position widget_type launcher_title])
    # Facebook/Instagram inbox settings-page build (see project doc
    # facebook-instagram-inbox-settings-build.md): page_id/instagram_id
    # are not secrets (they're the same ids the Meta App dashboard shows
    # any admin), page_name/username/name/profile_picture_url are
    # display-only, and reauthorization_required drives the Settings
    # tab's "reconnect" banner (Reauthorizable concern). page_access_token/
    # user_access_token/access_token stay excluded, same reasoning as
    # every other channel type's encrypted secret columns above.
    when Channel::FacebookPage
      channel.as_json(only: %i[page_id page_name instagram_id reauthorization_required])
    when Channel::Instagram
      channel.as_json(only: %i[instagram_id username name profile_picture_url reauthorization_required])
    # RCS inbox-creation flow build (rcs-inbox-settings-and-create-flow-build.md):
    # api_key itself stays excluded, same reasoning as every other
    # channel type's encrypted secret columns above -- only
    # `infobip_api_key_set` (a plain boolean, merged on below) tells the
    # Settings page whether a per-channel override exists, without ever
    # exposing its value -- kept `infobip_`-prefixed (rather than plain
    # `api_key_set`) since Channel::Sms already has its own unrelated
    # `api_key_set` in this same flat response shape (see that case
    # below) and every channel's fields land in one un-namespaced object.
    # `configured` isn't a real column -- see
    # Channel::RcsInfobip#configured? -- merged on here so the Settings
    # page can show a "not configured yet" banner without the frontend
    # re-deriving that same presence check itself. Extended in
    # rcs-sender-registration-wizard-build.md with the full
    # sender-registration wizard's own fields (brand_name through
    # setup_step/submitted_at) plus infobip_sender_status/rejection_reason.
    # infobip_agent_id/infobip_sender_status are now actually written by
    # InfobipRcsSenderRegistrationService on approval (see
    # Api::Internal::RcsSendersController#approve, the platform Super
    # Admin review queue -- rcs-sender-super-admin-only.md) rather than
    # sitting unused -- see that service's own header comment. base_url is in
    # this list (not a secret -- just which URL this channel calls),
    # same hybrid Floatchat-web-app's own reference uses (see
    # Channel::RcsInfobip#resolved_base_url/#resolved_api_key's own
    # comment). `sender_name`/`base_url`/`api_key` (renamed from this
    # column's own earlier `sender_id`/`infobip_base_url`/`infobip_api_key`
    # — see AlignChannelRcsInfobipWithReference) now match the reference's
    # own column names exactly, at the user's explicit "match
    # Floatchat-web-app's schema exactly" direction.
    when Channel::RcsInfobip
      channel.as_json(only: %i[
        sender_name display_name description status
        brand_name hosting_region billing_category use_case
        brand_color logo_url banner_url
        phone_number phone_label email_address email_label website_url website_label
        privacy_policy_url terms_of_service_url
        setup_step submitted_at infobip_sender_status infobip_agent_id rejection_reason
        base_url infobip_subscription_id webhook_registered_at
      ]).merge(configured: channel.configured?, infobip_api_key_set: channel.api_key.present?)
    # Email inbox settings-page build (user request, 2026-09-16): provider
    # is 'google' / 'microsoft' (OAuth, see Channel::Email#oauth_provider?)
    # or 'other' (manual IMAP/SMTP). imap_password/smtp_password/
    # oauth_access_token/oauth_refresh_token/oauth_token_expires_at all
    # stay excluded, same reasoning as every other channel type's
    # encrypted secret columns above -- the settings page's password
    # fields are write-only (see #update_channel_attributes! below) and
    # never need to be read back. reauthorization_required drives the
    # same "connection lost" messaging Facebook/Instagram already use.
    when Channel::Email
      channel.as_json(only: %i[email forward_to_email provider imap_enabled imap_address imap_port imap_login
                                imap_enable_ssl smtp_enabled smtp_address smtp_port smtp_login smtp_domain
                                smtp_enable_ssl_tls smtp_enable_starttls_auto reauthorization_required])
    # Business-hours/CSAT-parity settings-page build (gap audit — Telegram/
    # WhatsApp/SMS had no settings screen at all, so #channel_summary never
    # needed a case for them; every other tab (Business Hours/CSAT/
    # Collaborators) already works for these channel types since it lives on
    # Inbox's own columns, not the channel). bot_token stays excluded, same
    # encrypted-secret-column reasoning as every other channel type above.
    when Channel::Telegram
      channel.as_json(only: %i[bot_name reauthorization_required])
    # access_token/d360_api_key are returned decrypted here (user request,
    # 2026-09-18) -- unlike every other channel type's secret columns
    # above, the WhatsApp Configuration tab shows the live key value with
    # a Copy button, matching Floatchat-web-app's own Configuration tab
    # (which returns provider_config.api_key in plaintext the same way).
    # The `_set` booleans are kept alongside for any caller still using
    # the old "currently set, blank to keep" convention. webhook_verify_token
    # was already not a secret -- it's the value the admin pastes into
    # Meta's own webhook-config UI, same category as WebWidget's hmac_token
    # above.
    when Channel::Whatsapp
      channel.as_json(only: %i[phone_number phone_number_id business_account_id provider
                                webhook_verify_token reauthorization_required])
        .merge(access_token: channel.access_token, access_token_set: channel.access_token.present?,
               d360_api_key: channel.d360_api_key, d360_api_key_set: channel.d360_api_key.present?)
    when Channel::WhatsappInfobip
      channel.as_json(only: %i[phone_number infobip_sender_id infobip_base_url status
                                quality_rating messaging_tier rejection_reason])
        .merge(infobip_api_key_set: channel.infobip_api_key.present?)
    # api_key/api_secret (Bandwidth) stay excluded -- only their presence is
    # exposed, same `_set` boolean convention as infobip_api_key_set above.
    when Channel::Sms
      provider_config = channel.provider_config || {}
      channel.as_json(only: %i[phone_number provider]).merge(
        provider_account_id: provider_config["account_id"],
        application_id: provider_config["application_id"],
        api_key_set: provider_config["api_key"].present?,
        api_secret_set: provider_config["api_secret"].present?
      )
    # auth_token/api_key_secret are returned decrypted here too (same
    # user request as Channel::Whatsapp above) -- only relevant to the
    # WhatsApp-via-Twilio Configuration tab (medium: 'whatsapp'); the SMS
    # settings page (medium: 'sms', same model) still only reads the
    # `_set` booleans, so this stays a safe additive change for it.
    when Channel::TwilioSms
      channel.as_json(only: %i[medium account_sid api_key_sid messaging_service_sid phone_number])
        .merge(auth_token: channel.auth_token, auth_token_set: channel.auth_token.present?,
               api_key_secret: channel.api_key_secret, api_key_secret_set: channel.api_key_secret.present?)
    end
  end

  # Merges #channel_summary + #member_uuids onto the normal column-based
  # JSON, so every existing `inbox.as_json` call site (index/show/
  # create/update/regenerate_token/avatar endpoints) picks up safe
  # channel fields and the current collaborator list for free, rather
  # than needing each controller action (or the frontend) to make a
  # second round trip for either. member_uuids is cheap (one indexed
  # query on inbox_members) and never sensitive beyond the company scope
  # every read here already goes through. avatar_url is a method, not a
  # column, so `super(options)`'s plain column dump never included it on
  # its own -- added explicitly here (Phase 7, task #7 follow-up) so
  # every one of those same call sites (not just the dedicated
  # avatar/upload_avatar/destroy_avatar actions) reflects the current
  # avatar without a second round trip, matching Floatchat-web-app's own
  # inbox.avatar_url being present on every inbox row the dashboard reads.
  def as_json(options = {})
    super(options).merge(channel: channel_summary, member_uuids: member_uuids, working_hours: weekly_schedule, avatar_url: avatar_url)
  end

  def api?
    channel_type == "Channel::Api"
  end

  def member_uuids
    inbox_members.pluck(:user_uuid)
  end

  # Chatwoot: Inbox#add_members/#remove_members. Diffs against current
  # membership before inserting (Chatwoot's own Inbox#add_members doesn't --
  # it relies on Api::V1::Accounts::InboxMembersController pre-diffing
  # params[:user_ids] against @inbox.members.pluck(:id) before ever calling
  # this method, see that controller's #agents_to_be_added_ids). inbox-api's
  # Api::Inboxes::MembersController#update instead re-sends the *full*
  # desired membership list to #add_members (including already-current
  # members) and only diffs for the remove side, so without this guard any
  # PUT that keeps an existing member would hit the unique index on
  # (inbox_id, user_uuid) via `validates :user_uuid, uniqueness: ...` and
  # raise ActiveRecord::RecordInvalid -- 422 on the ordinary "add one more
  # agent" case. Matches Team#add_members's existing diff-before-create
  # style for the same reason.
  # @param user_uuids [Array<String>]
  def add_members(user_uuids)
    (user_uuids - member_uuids).each { |uuid| inbox_members.create!(user_uuid: uuid) }
    reload.member_uuids
  end

  # @param user_uuids [Array<String>]
  def remove_members(user_uuids)
    inbox_members.where(user_uuid: user_uuids).destroy_all
    reload.member_uuids
  end

  # Chatwoot: Inbox#assignable_agents unions inbox members with account
  # administrators, since any admin can be assigned regardless of explicit
  # inbox membership. inbox-api has no local Users/roles table to identify
  # "administrator" (plan §3a), so that half is dropped — assignable here
  # means "explicit inbox_members" only. Callers needing admin-level
  # assignment should add the admin as an explicit member.
  def assignable_agent_uuids
    member_uuids
  end

  # Chatwoot: Inbox#member_ids_with_assignment_capacity (legacy/non-"v2"
  # branch only — Assignment V2's `filter_by_capacity(available_agents)`
  # path isn't ported, see AgentAssignmentService's header comment).
  # max_assignment_limit caps how many currently-open conversations an
  # agent can hold before round-robin skips them.
  def member_uuids_with_assignment_capacity
    return member_uuids unless enable_auto_assignment?

    limit = auto_assignment_config && auto_assignment_config["max_assignment_limit"]
    return member_uuids if limit.blank?

    overloaded = member_uuids.select do |uuid|
      conversations.open.where(assignee_uuid: uuid).count >= limit.to_i
    end
    member_uuids - overloaded
  end

  # Chatwoot: OutOfOffisable#out_of_office? — true only when the inbox
  # owner has turned working-hours enforcement on AND today's row says
  # the inbox is currently closed. working_hours_enabled off means the
  # inbox is always considered "open" (out-of-office never fires).
  def out_of_office?
    return false unless working_hours_enabled?

    todays_hours = WorkingHour.today(self)
    todays_hours.present? && todays_hours.closed_now?
  end

  # Chatwoot: OutOfOffisable#working_hours? (named `working_now?` here to
  # avoid colliding with the `has_many :working_hours` association).
  def working_now?
    !out_of_office?
  end

  # Chatwoot: OutOfOffisable#weekly_schedule — the 7 rows in day order,
  # for rendering a settings UI.
  def weekly_schedule
    working_hours.order(:day_of_week).as_json
  end

  # Chatwoot: OutOfOffisable#update_working_hours. Replaces the whole
  # week: destroys existing rows and recreates from the given attributes,
  # same all-or-nothing semantics as Chatwoot's version (each day is
  # fully specified by the caller, not merged).
  #
  # @param working_hours_params [Array<Hash>] one hash per day, keys from OFFISABLE_ATTRS.
  def update_working_hours(working_hours_params)
    return if working_hours_params.blank?

    transaction do
      working_hours.destroy_all
      working_hours_params.each do |day_params|
        working_hours.create!(day_params.merge(company_uuid: company_uuid))
      end
    end
    reload.weekly_schedule
  end

  private

  def set_uuid
    self.uuid ||= SecureRandom.uuid
  end

  # Phase 7, task #7 — content-type/size validation on the attached
  # avatar, same shape as Attachment#acceptable_file (see that model's
  # comment) though unconditional here (an inbox avatar has no
  # Web-Widget-only carve-out — every channel type's avatar upload goes
  # through an authenticated agent, not a public form).
  def acceptable_avatar
    return unless avatar.attached?

    errors.add(:avatar, "size is too big") if avatar.byte_size > AVATAR_MAX_SIZE_MB.megabytes
    errors.add(:avatar, "type not supported") unless AVATAR_CONTENT_TYPES.include?(avatar.content_type)
  end

  # Chatwoot: OutOfOffisable#create_default_working_hours (after_create
  # callback). Sunday/Saturday closed_all_day; Monday-Friday 9:00-17:00.
  def create_default_working_hours
    (0..6).each do |day|
      working_hours.create!(
        company_uuid: company_uuid,
        day_of_week: day,
        closed_all_day: [0, 6].include?(day),
        open_hour: 9,
        open_minutes: 0,
        close_hour: 17,
        close_minutes: 0
      )
    end
  end

  def ensure_valid_max_assignment_limit
    return if auto_assignment_config.blank?

    limit = auto_assignment_config["max_assignment_limit"]
    return if limit.blank?

    errors.add(:auto_assignment_config, "max_assignment_limit must be a positive integer") unless limit.to_i.positive?
  end

  def purge_channel_dependents
    rcs_campaign_ids = Broadcasting::RcsCampaign.where(inbox_id: id).select(:id)
    Broadcasting::RcsRecipient.where(rcs_message_id: rcs_campaign_ids).delete_all
    Broadcasting::RcsCampaign.where(inbox_id: id).delete_all
    Broadcasting::RcsTemplate.where(inbox_id: id).delete_all

    email_campaign_ids = EmailCampaign.where(inbox_id: id).select(:id)
    EmailCampaignRecipient.where(email_campaign_id: email_campaign_ids).delete_all
    EmailCampaign.where(inbox_id: id).delete_all

    Webhook.where(inbox_id: id).delete_all
    Broadcasting::CascadeAttempt.where(inbox_id: id).update_all(inbox_id: nil)
  end

  # Chatwoot: Inbox#delete_round_robin_agents (clears the Redis queue when
  # the inbox itself is destroyed).
  def delete_round_robin_agents
    InboxRoundRobinService.new(inbox: self).clear_queue
  end
end
