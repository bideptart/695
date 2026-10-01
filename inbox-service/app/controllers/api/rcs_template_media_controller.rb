# Media (image/video) uploads for RCS Rich Card / Carousel templates.
# Deliberately NOT attached to a specific RcsTemplate row via
# has_one_attached/has_many_attached: the reference app's template form
# uploads media inline, per-card, as the user builds the form — before
# the template itself is ever saved (there's no template id yet to
# attach to). Same "upload now, get back a durable URL, embed that URL
# in the JSON payload saved later" shape as
# Channel::RcsInfobip's own logo/banner upload, just with the blob kept
# standalone (ActiveStorage::Blob.create_and_upload!) instead of bound
# to a parent record — a template's `content` jsonb simply stores the
# returned url, same as it stores any other field.
class Api::RcsTemplateMediaController < Api::BaseController
  MAX_SIZE_MB = 10
  ALLOWED_CONTENT_TYPES = %w[image/jpeg image/png video/mp4].freeze
  TOKEN_PURPOSE = "rcs_template_media"

  def create
    file = params.require(:media)

    unless ALLOWED_CONTENT_TYPES.include?(file.content_type)
      return render json: { success: false, error: { message: "Unsupported file type — use JPG, PNG, or MP4" } }, status: :unprocessable_entity
    end
    if file.size > MAX_SIZE_MB.megabytes
      return render json: { success: false, error: { message: "File exceeds #{MAX_SIZE_MB}MB" } }, status: :unprocessable_entity
    end

    blob = ActiveStorage::Blob.create_and_upload!(io: file, filename: file.original_filename, content_type: file.content_type)
    render_success({ key: blob.key, url: public_media_url(blob), content_type: blob.content_type })
  end

  private

  def public_media_url(blob)
    token = Rails.application.message_verifier(TOKEN_PURPOSE).generate(blob.key)
    Rails.application.routes.url_helpers.api_public_rcs_template_media_url(token, host: ENV.fetch("FRONTEND_URL", "http://localhost:3002"))
  end
end
