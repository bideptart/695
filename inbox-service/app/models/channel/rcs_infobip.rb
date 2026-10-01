# Trimmed from Floatchat-web-app's app/models/channel/rcs_infobip.rb.
# `account_id` -> `company_uuid`. Dropped (scope decision — heavy infra,
# not core Channel/Inbox/Conversation/Message behavior): the Super-Admin
# review workflow and the real Infobip sender-registration/webhook-
# subscription API calls that workflow triggers on approval
# (infobip_agent_id, infobip_subscription_id, webhook_registered_at,
# reviewed_at/reviewed_by — none of those columns exist here); the
# scheduled carrier-status polling job (no job queue exists in this
# build anyway); keyword auto-responder (STOP/UNSUBSCRIBE/HELP/INFO).
# What IS built (rcs-sender-registration-wizard-build.md): the 3-step
# wizard's own data-entry fields and `setup_step`/`status` tracking —
# presentation/metadata a settings page can collect and show, not a
# real registration pipeline. `status` therefore stays "pending" once
# submitted until/unless the admin-approval half gets built later.
#
# `sender_name` is this channel's immutable API-slug column — the value
# InfobipRcsService puts in the outbound `sender` field. Renamed from
# this model's own earlier `sender_id` to match the reference exactly
# (see AlignChannelRcsInfobipWithReference) at the user's explicit
# "match Floatchat-web-app's schema exactly" direction — that migration's
# own header comment has the full history of why it was named
# differently before.
#
# `display_name` (Step 2's public profile name) is a distinct column —
# unlike the reference, which only has `sender_name`/`display_name` as
# two separately-named concepts from day one, this model briefly had
# `sender_name` mean the *display* name in an earlier, simpler build
# before being renamed to `display_name` — do not confuse the two.
class Channel::RcsInfobip < ApplicationRecord
  self.table_name = "channel_rcs_infobip"

  encrypts :api_key

  STATUSES = { pending: "pending", approved: "approved", rejected: "rejected", deleted: "deleted" }.freeze
  enum status: STATUSES

  HOSTING_REGIONS = %w[ASIA_PACIFIC NORTH_AMERICA EUROPE SOUTH_AMERICA].freeze
  BILLING_CATEGORIES = %w[non_conversational conversational].freeze
  USE_CASES = %w[otp transactional promotional multi_use].freeze

  has_one :inbox, as: :channel, dependent: :destroy_async

  # Direct upload for the wizard's Step 2 Logo/Banner fields. Originally
  # these were paste-a-URL-only, then briefly routed through default-api's
  # generic media-upload pipeline -- moved here because that pipeline's
  # *read* side is authenticated (one company can't read another's, see
  # frontend's lib/company-logo.ts), and Infobip has no session with this
  # app to authenticate with. Same has_one_attached (ActiveStorage)
  # mechanism Inbox#avatar and Attachment#file already use in this
  # codebase; see #logo_image_url/#banner_image_url below for how the
  # *public* URL side works instead.
  has_one_attached :logo_image
  has_one_attached :banner_image

  # Matches the wizard's own printed restriction ("Supported: .jpg, .jpeg,
  # .png", "Max size: 1 MB") -- tighter than Inbox::AVATAR_MAX_SIZE_MB
  # (15MB, gif allowed), since these are compliance/carrier-facing brand
  # assets with Infobip's own stated limits, not an internal-only avatar.
  RCS_IMAGE_MAX_SIZE_MB = 1
  RCS_IMAGE_CONTENT_TYPES = %w[image/jpeg image/png].freeze

  # Purpose string for the signed token Api::PublicRcsSenderImagesController
  # verifies -- see #public_image_url below and that controller's own
  # header comment for why a signed token rather than a raw sequential id.
  RCS_IMAGE_TOKEN_PURPOSE = "rcs_sender_image"

  validates :company_uuid, presence: true
  # RCS inbox-creation flow build (rcs-inbox-settings-and-create-flow-build.md):
  # sender_id/infobip_base_url/infobip_api_key used to be `presence: true`
  # here, required at inbox-creation time — matching Floatchat-web-app's
  # own two-step flow instead (name -> create -> fill in the rest on the
  # inbox's Settings page) means a freshly created channel legitimately
  # has none of these yet. `allow_nil` on sender_id's uniqueness check: a
  # standard DB unique index (see the migration) already permits any
  # number of NULLs, so this just matches that at the Rails validation
  # layer instead of raising here first on a case the DB would have
  # allowed anyway.
  validates :sender_name,
            uniqueness: { scope: :company_uuid }, allow_nil: true,
            format: { with: /\A[a-zA-Z0-9_-]{1,40}\z/, allow_nil: true,
                      message: "letters, numbers, dashes, underscores only (max 40)" }
  # RCS Sender registration wizard build (rcs-sender-registration-wizard-build.md):
  validates :brand_name, uniqueness: { scope: :company_uuid, case_sensitive: false }, allow_nil: true
  validates :hosting_region, inclusion: { in: HOSTING_REGIONS }, allow_nil: true
  validates :billing_category, inclusion: { in: BILLING_CATEGORIES }, allow_nil: true
  validates :use_case, inclusion: { in: USE_CASES }, allow_nil: true
  validates :display_name, length: { maximum: 40 }, allow_nil: true
  validates :description, length: { maximum: 100 }, allow_nil: true
  validates :brand_color,
            format: { with: /\A#[0-9A-Fa-f]{6}\z/, allow_blank: true, message: "must be #RRGGBB" }
  validate :acceptable_logo_image
  validate :acceptable_banner_image
  # Mirrors the reference's own contact_present validation: only checked
  # once the wizard has already reached step 3 (submitted for review),
  # so it guards against retroactively blanking out every contact field
  # afterward rather than gating the step2->step3 UI transition itself
  # (that gate is a frontend-only check before saving step 2, same as
  # the reference — see rcs-inbox-settings.tsx's step2Errors()).
  validate :contact_present, if: -> { setup_step.to_i >= 3 }

  # `brand_name` is NOT NULL at the DB level (AlignChannelRcsInfobipWithReference,
  # matching the reference exactly), but this app's own creation flow is
  # deliberately name-only (see this class's header comment) -- a fresh
  # channel legitimately has no brand name yet, filled in later on the
  # RCS Sender wizard's Step 1. Defaulting it here (same placeholder the
  # migration backfilled existing rows with) satisfies the constraint
  # without requiring Api::InboxesController#create_channel! to invent
  # one; Step 1's own save overwrites it with the real value.
  before_validation :default_brand_name, on: :create

  def name
    "Rcs Infobip"
  end

  # Whether this channel has everything InfobipRcsService needs to
  # actually send -- see that service's own guard, and the inbox
  # settings page's "not configured yet" banner (channel_summary
  # exposes this as `configured`). Deliberately independent of the
  # sender-registration wizard's own `setup_step`/`status` — a channel
  # can be technically configured to send before (or without ever)
  # completing the business/compliance profile wizard, and vice versa.
  def configured?
    sender_name.present? && resolved_base_url_valid? && resolved_api_key.present?
  end

  # REVERSED from a brief platform-wide-only pass (see
  # rcs-sender-registration-approval-build.md's "global credentials"
  # follow-up section) back to this exact hybrid, at the user's explicit
  # "I need same as Floatchat-web-app" -- read directly from that
  # reference's own app/models/channel/rcs_infobip.rb:
  #
  #   def resolved_api_key
  #     api_key.presence || ENV.fetch('INFOBIP_API_KEY', '')
  #   end
  #   def client
  #     @client ||= Rcs::Infobip::Client.new(
  #       api_key: resolved_api_key, base_url: base_url.presence || DEFAULT_BASE_URL)
  #   end
  #
  # i.e. a per-channel override (this table's own column) wins if
  # present; the API key alone falls back further to a platform-wide
  # INFOBIP_API_KEY env var; the base URL's fallback is a hardcoded
  # constant, not an env var -- the reference has no INFOBIP_BASE_URL
  # env var at all. Field names now match the reference's own
  # `base_url`/`api_key` exactly (see AlignChannelRcsInfobipWithReference,
  # which renamed this table's earlier `infobip_base_url`/`infobip_api_key`).
  DEFAULT_BASE_URL = "https://api.infobip.com"

  def resolved_base_url
    base_url.presence || DEFAULT_BASE_URL
  end

  def resolved_api_key
    api_key.presence || ENV.fetch("INFOBIP_API_KEY", "")
  end

  # Guards against a malformed infobip_base_url override reaching Faraday
  # as a raw connection URL -- Faraday.new(url: "not-a-url") doesn't raise
  # until the first actual request, and then as a bare URI::BadURIError
  # ("both URI are relative"), not this app's own clear ConfigurationError.
  # DEFAULT_BASE_URL itself is always a valid absolute URL, so this only
  # ever trips when a channel has its own infobip_base_url set to
  # something that isn't one (e.g. a scheme-less host typed into the
  # Settings tab, or a leftover value from testing before this column was
  # actually validated). #configured? and both Infobip services use this
  # instead of a plain .present? check.
  def resolved_base_url_valid?
    uri = URI.parse(resolved_base_url.to_s)
    uri.is_a?(URI::HTTP) && uri.host.present?
  rescue URI::InvalidURIError
    false
  end

  # Same "own controller action instead of rails_blob_url" pattern as
  # Inbox#avatar_url/Attachment#file_url (see those methods' own comments
  # for why: this api_only app doesn't load the full ActionController::Base
  # stack ActiveStorage's own file-serving controllers need).
  #
  # Unlike Attachment#file_url (a signed, 24h-expiring URL meant for one
  # outbound message send -- see that method's own comment), the token
  # here is signed but does NOT expire: a sender's logo/banner is a
  # standing part of its brand profile that Infobip may re-fetch at any
  # point long after upload, not a one-time send that's fine to go stale.
  # Still a signed token rather than a bare sequential id, for the same
  # "not an open download-any-company's-file-by-guessing-a-number
  # endpoint" reason Api::PublicAttachmentsController's own comment gives
  # -- see Api::PublicRcsSenderImagesController for the verifying side.
  def logo_image_url
    public_image_url(:logo_image)
  end

  def banner_image_url
    public_image_url(:banner_image)
  end

  # For Api::Internal::RcsSendersController's platform Super Admin review
  # queue (rcs-sender-super-admin-only.md) -- cross-company, so this
  # includes company_uuid/inbox_id unlike a tenant-facing json render
  # would need to. Same field set Inbox#channel_summary already exposes
  # to the owning tenant (kept in sync deliberately -- a reviewer should
  # see exactly what the submitting company sees), plus the two ids.
  # `api_key`/`base_url` (send credentials) stay excluded -- same secret-
  # column omission every other channel's #channel_summary case follows.
  def as_admin_json
    as_json(only: %i[
      id company_uuid sender_name display_name description status
      brand_name hosting_region billing_category use_case
      brand_color logo_url banner_url
      phone_number phone_label email_address email_label website_url website_label
      privacy_policy_url terms_of_service_url
      setup_step submitted_at infobip_sender_status infobip_agent_id rejection_reason
      created_at updated_at
    ]).merge(inbox_id: inbox&.id, inbox_name: inbox&.name, configured: configured?)
  end

  def deliver_message!(message)
    InfobipRcsService.new(channel: self).send_text!(message)
  end

  # RCS Broadcasting -- shared by Broadcasting::RcsBroadcastJob so a
  # campaign send doesn't need its own copy of InfobipRcsService's
  # connection/response-parsing logic. Unlike InfobipRcsService#send!
  # (which is built around a conversation `Message`), this takes an
  # already-built `content` hash (Broadcasting::Rcs::ContentBuilder's
  # output) and a raw destination number, and returns the provider's
  # message id on success. Raises on a non-2xx response -- the caller
  # (RcsBroadcastJob) is the one that knows how to record a recipient
  # failure, same division of responsibility InfobipRcsService itself
  # has with BaseChannelSendService's caller.
  def send_broadcast_content!(to:, content:)
    response = infobip_connection.post("/rcs/2/messages") do |req|
      req.body = {
        messages: [
          { sender: sender_name, destinations: [{ to: to.to_s.gsub(/\D/, "") }], content: content },
        ],
      }
    end

    body = response.body.is_a?(Hash) ? response.body : {}
    unless response.success?
      error = body.dig("requestError", "serviceException", "text") || body["title"] || body.to_s
      raise "Infobip RCS send failed: #{error.to_s.truncate(500)}"
    end

    body.dig("messages", 0, "messageId") || body["bulkId"]
  end

  private

  def infobip_connection
    Faraday.new(url: resolved_base_url) do |f|
      f.request :json
      f.headers["Authorization"] = "App #{resolved_api_key}"
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def public_image_url(attachment_name)
    attachment = public_send(attachment_name)
    return "" unless attachment.attached?

    token = Rails.application.message_verifier(RCS_IMAGE_TOKEN_PURPOSE).generate("#{id}:#{attachment_name}")
    Rails.application.routes.url_helpers.api_public_rcs_sender_image_url(token, host: ENV.fetch("FRONTEND_URL", "http://localhost:3002"))
  end

  def acceptable_logo_image
    acceptable_rcs_image(:logo_image)
  end

  def acceptable_banner_image
    acceptable_rcs_image(:banner_image)
  end

  # Shared by both -- same shape as Inbox#acceptable_avatar, just against
  # RCS_IMAGE_MAX_SIZE_MB/RCS_IMAGE_CONTENT_TYPES instead of that method's
  # own AVATAR_* constants.
  def acceptable_rcs_image(attachment_name)
    attachment = public_send(attachment_name)
    return unless attachment.attached?

    errors.add(attachment_name, "size is too big") if attachment.byte_size > RCS_IMAGE_MAX_SIZE_MB.megabytes
    errors.add(attachment_name, "type not supported") unless RCS_IMAGE_CONTENT_TYPES.include?(attachment.content_type)
  end

  def contact_present
    return if phone_number.present? || email_address.present? || website_url.present?

    errors.add(:base, "At least one contact (phone, email, or website) is required before submitting")
  end

  # A random suffix (not e.g. the row's own id, unassigned until insert)
  # keeps a second name-only creation for the same company from tripping
  # the brand_name uniqueness validation just above against the first
  # one's placeholder.
  def default_brand_name
    self.brand_name = "Untitled brand #{SecureRandom.hex(4)}" if brand_name.blank?
  end
end
