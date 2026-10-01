# Trimmed from Floatchat-web-app's app/models/attachment.rb. `account_id`
# -> `company_uuid`. Uses the same `has_one_attached :file` (ActiveStorage)
# mechanism Chatwoot's own Attachment does.
#
# Dropped: `thumb_url`/image variant generation (needs the
# `image_processing` gem + libvips/ImageMagick — not added, see Gemfile
# comment; `file_url`/`download_url` — the original file — work fine
# without it), the Instagram-incoming-message thumb_url override (depends
# on the dropped thumb_url), and `GlobalConfigService`-driven file-size
# limits (a Chatwoot superadmin feature with no equivalent here — a plain
# `MAX_FILE_UPLOAD_SIZE_MB` constant instead).
#
# `file_url`/`download_url` point at this app's own
# `Api::AttachmentsController#download` rather than Rails'
# `rails_blob_url`/`url_for(file)` helpers — those need
# ActiveStorage's own file-serving controllers, which expect a full
# `ActionController::Base` stack (view rendering) this api_only app
# doesn't load. See that controller for the explicit `send_data` route
# used instead.
class Attachment < ApplicationRecord
  self.table_name = "attachments"

  MAX_FILE_UPLOAD_SIZE_MB = 40
  ACCEPTABLE_FILE_TYPES = %w[
    text/csv text/plain text/rtf
    application/json application/pdf
    application/zip application/x-7z-compressed application/vnd.rar application/x-tar
    application/msword application/vnd.ms-excel application/vnd.ms-powerpoint application/rtf
    application/vnd.oasis.opendocument.text
    application/vnd.openxmlformats-officedocument.presentationml.presentation
    application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
    application/vnd.openxmlformats-officedocument.wordprocessingml.document
  ].freeze

  enum file_type: {
    image: 0, audio: 1, video: 2, file: 3, location: 4, fallback: 5, share: 6,
    story_mention: 7, contact: 8, ig_reel: 9, ig_post: 10, ig_story: 11, embed: 12
  }

  belongs_to :message
  has_one_attached :file

  before_save :set_extension
  validate :acceptable_file
  validates :external_url, length: { maximum: 2048 }
  validates :company_uuid, presence: true

  def push_event_data
    base_data.merge(metadata_for_file_type)
  end

  # Direct, unprocessed original — see class comment on why this isn't
  # `rails_blob_url`.
  #
  # Phase 0 (media-messages-handling-plan.md) — switched from the
  # authenticated `api_attachment_download_url` (bearer-token gated, so
  # an outside provider fetching this server-to-server always 401'd) to
  # the signed, expiring `api_public_attachment_url`
  # (Api::PublicAttachmentsController). This is what makes an outbound
  # media send actually deliverable: WhatsApp/Messenger/Instagram/
  # Telegram/Infobip all send media "by URL", and that URL has to be
  # fetchable by Meta's/Telegram's/Infobip's own servers, not just an
  # agent's already-authenticated browser. 24h expiry matches the same
  # order of magnitude WhatsApp's own inbound media URLs use (see
  # WhatsappCloudApiService#media_url's comment) -- long enough for a
  # provider to fetch it promptly after we hand it the link, short
  # enough that an old message's attachment link doesn't stay live
  # forever. FRONTEND_URL is this app's own publicly-reachable base URL
  # (same env var Inbox#avatar and TwilioSmsService's status-callback URL
  # already rely on) -- in local dev that has to be the current ngrok
  # tunnel, not localhost, or a provider fetch will fail exactly the same
  # way this endpoint used to 401.
  # Rounded to the top of the hour rather than `expires_in: 24.hours`
  # (Time.current-based) -- MessageVerifier#generate signs `id` +
  # `expires_at` together, so two calls a few seconds apart previously
  # never produced the same token/URL for the SAME attachment. The
  # frontend loads this URL into a `blob:` object URL cached by the URL
  # STRING (see use-media-object-url.ts's header comment), so a URL that
  # changes on every conversation re-fetch/poll re-triggered that fetch
  # every time -- visibly, the image/audio flickering out to its loading
  # placeholder and back on the dashboard. Rounding keeps repeated calls
  # within the same clock hour byte-identical (still ~23-24h of validity
  # overall, same order of magnitude as before) without giving up
  # expiry entirely.
  def file_url
    return "" unless file.attached?

    expires_at = 24.hours.from_now.change(min: 0, sec: 0)
    token = Rails.application.message_verifier(Api::PublicAttachmentsController::TOKEN_PURPOSE).generate(id, expires_at: expires_at)
    Rails.application.routes.url_helpers.api_public_attachment_path(token)
  end
  alias download_url file_url

  def with_attached_file?
    %w[image audio video file].include?(file_type)
  end

  # Phase 4 (media-messages-handling-plan.md) — the attachments table has
  # no filename/size columns of its own (checked directly against
  # schema.rb); these were only ever assembled ad hoc inside the private
  # #file_metadata/#push_event_data methods below, never exposed to the
  # generic `as_json(methods: ...)` MESSAGE_JSON_OPTS the frontend reads
  # (see Api::Conversations::MessagesController). Public now so the
  # message-thread document/PDF bubble can show a real filename and size
  # instead of just a bare "Open file" link. `filename` falls back to
  # `fallback_title` for an `external_url`-only inbound attachment (no
  # local ActiveStorage blob to read a real filename from — e.g. a
  # Messenger/WhatsApp media ref that was never re-hosted locally);
  # `file_size` has no such fallback (Meta/Telegram/etc.'s inbound
  # payloads don't hand us a byte count) and is nil for those.
  def filename
    file.attached? ? file.filename.to_s : fallback_title
  end

  def file_size
    file.attached? ? file.byte_size : nil
  end

  private

  def base_data
    { id: id, message_id: message_id, file_type: file_type, company_uuid: company_uuid }
  end

  def metadata_for_file_type
    case file_type.to_sym
    when :location
      { coordinates_lat: coordinates_lat, coordinates_long: coordinates_long, fallback_title: fallback_title, data_url: external_url }
    when :fallback
      { fallback_title: fallback_title, data_url: external_url }
    when :contact
      { fallback_title: fallback_title, meta: meta || {} }
    when :embed
      { data_url: external_url }
    else
      file.attached? ? file_metadata : { data_url: external_url, thumb_url: "" }
    end
  end

  def file_metadata
    {
      extension: extension,
      content_type: file.content_type,
      data_url: file_url,
      file_size: file.byte_size,
    }
  end

  def set_extension
    return unless file.attached?
    return if extension.present?

    self.extension = File.extname(file.filename.to_s).delete_prefix(".").presence
  end

  # Chatwoot only enforces this for the Web Widget channel (an
  # unauthenticated, public-facing upload surface) — API-driven uploads
  # from an authenticated agent aren't size/type limited here either.
  def should_validate_file?
    return false unless file.attached?
    return false if message.blank?

    message.inbox&.channel_type == "Channel::WebWidget"
  end

  def acceptable_file
    return unless should_validate_file?

    errors.add(:file, "size is too big") if file.byte_size > MAX_FILE_UPLOAD_SIZE_MB.megabytes
    content_type = file.content_type
    media_file = content_type.start_with?("image/", "video/", "audio/")
    errors.add(:file, "type not supported") unless media_file || ACCEPTABLE_FILE_TYPES.include?(content_type)
  end
end
