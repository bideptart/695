# Unauthenticated logo/banner fetch for Infobip's own systems -- same
# "the caller isn't an authenticated UCASS agent" reasoning as
# Api::PublicAttachmentsController (see that controller's own header
# comment), reused here for the RCS Sender-registration wizard's Step 2
# Logo/Banner fields. Those originally shipped paste-a-URL-only, then
# briefly went through default-api's generic media-upload pipeline; moved
# here (rcs-sender-registration-wizard-build.md's "moved to inbox-api"
# note) because that pipeline's read side requires this app's own login,
# which Infobip has no way to supply.
#
# Differs from Api::PublicAttachmentsController in one respect: that
# token expires (24h -- right for a one-time outbound message send, see
# Attachment#file_url's own comment) where this one does NOT (see
# Channel::RcsInfobip#public_image_url) -- a sender's logo/banner is a
# standing part of its brand profile, something Infobip may re-fetch at
# any point long after upload, not a one-time send that's fine to go
# stale. Still a signed token rather than a raw sequential id, for the
# same "not an open download-any-company's-file-by-guessing-a-number
# endpoint" reason Api::PublicAttachmentsController's own comment gives.
class Api::PublicRcsSenderImagesController < ActionController::API
  TOKEN_PURPOSE = Channel::RcsInfobip::RCS_IMAGE_TOKEN_PURPOSE
  ALLOWED_ATTACHMENTS = %w[logo_image banner_image].freeze

  def show
    channel = Channel::RcsInfobip.find(verified_channel_id)
    attachment = channel.public_send(verified_attachment_name)
    return render(json: { success: false, error: { message: "no image attached" } }, status: :not_found) unless attachment.attached?

    send_data attachment.download, filename: attachment.filename.to_s, type: attachment.content_type, disposition: "inline"
  rescue ActiveSupport::MessageVerifier::InvalidSignature, ActiveRecord::RecordNotFound
    render json: { success: false, error: { message: "invalid link" } }, status: :not_found
  end

  private

  # Verified once, memoized, so a malformed/tampered token only ever
  # fails the signature check a single time per request rather than
  # twice (once for the id, once for the attachment name).
  def verified_token_parts
    @verified_token_parts ||= begin
      raw = Rails.application.message_verifier(TOKEN_PURPOSE).verify(params[:token])
      channel_id, attachment_name = raw.to_s.split(":")
      raise ActiveRecord::RecordNotFound unless ALLOWED_ATTACHMENTS.include?(attachment_name)

      [channel_id, attachment_name]
    end
  end

  def verified_channel_id
    verified_token_parts.first
  end

  def verified_attachment_name
    verified_token_parts.second
  end
end
