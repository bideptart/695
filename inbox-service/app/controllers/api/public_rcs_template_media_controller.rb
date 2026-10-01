# Unauthenticated media fetch for RCS Template Rich Card/Carousel images
# and videos — same "Infobip/Google has no session with this app to
# authenticate with" reasoning as Api::PublicRcsSenderImagesController
# (see that controller's own header comment), just resolving a
# standalone ActiveStorage::Blob by its signed key rather than an
# attachment on a specific model. Token does not expire — a template's
# media is standing content that may be fetched at send time long after
# upload, not a one-time-use link.
class Api::PublicRcsTemplateMediaController < ActionController::API
  TOKEN_PURPOSE = Api::RcsTemplateMediaController::TOKEN_PURPOSE

  def show
    blob = ActiveStorage::Blob.find_by!(key: verified_blob_key)
    send_data blob.download, filename: blob.filename.to_s, type: blob.content_type, disposition: "inline"
  rescue ActiveSupport::MessageVerifier::InvalidSignature, ActiveRecord::RecordNotFound
    render json: { success: false, error: { message: "invalid link" } }, status: :not_found
  end

  private

  def verified_blob_key
    Rails.application.message_verifier(TOKEN_PURPOSE).verify(params[:token])
  end
end
