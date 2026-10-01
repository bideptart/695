# Unauthenticated attachment download for outside providers -- Meta
# (WhatsApp/Messenger/Instagram), Telegram, Twilio, Bandwidth, Infobip --
# fetching a file this app hosts as part of an outbound media send (see
# media-messages-handling-plan.md's Phase 0, and Attachment#file_url,
# which generates the signed token this action verifies). Deliberately
# NOT under Api::BaseController/ApplicationController's bearer-token auth
# -- same "the caller isn't an authenticated UCASS agent" reasoning as
# Api::FacebookWebhookController/Api::WebhooksController -- a provider
# fetching this URL server-to-server has no bearer token to send.
#
# Scoped by a signed, time-limited token instead of a raw sequential id
# (which is what Api::AttachmentsController#download uses, safely, only
# because that one IS behind bearer auth) -- this is deliberately not an
# open "download any company's file by guessing a number" endpoint.
# ActiveSupport::MessageVerifier both signs (tamper-proof: the token
# can't be edited to point at a different attachment id) and expires
# (old links stop working) without needing a new gem or a DB-backed
# token table -- see Attachment#file_url for how the token is minted.
class Api::PublicAttachmentsController < ActionController::API
  TOKEN_PURPOSE = "attachment_download"

  def show
    attachment = Attachment.find(verified_attachment_id)
    return render(json: { success: false, error: { message: "no file attached" } }, status: :not_found) unless attachment.file.attached?

    send_data attachment.file.download, filename: attachment.file.filename.to_s, type: attachment.file.content_type, disposition: "inline"
  rescue ActiveSupport::MessageVerifier::InvalidSignature, ActiveRecord::RecordNotFound
    render json: { success: false, error: { message: "invalid or expired link" } }, status: :not_found
  rescue StandardError => e
    # `attachment.file.attached?` above only confirms the ActiveStorage
    # blob ROW exists -- it says nothing about whether the actual bytes
    # are still readable. With local-disk storage (config/storage.yml)
    # that's not guaranteed: if this request lands on a process/container
    # that never received the file (e.g. it was written by whichever web
    # or Sidekiq process handled the original inbound webhook -- see
    # MediaDownloadService/InboundMessageBuilder#create_incoming_message!
    # -- and this read hits a different one with its own local disk),
    # `file.download` raises (ENOENT and friends aren't rescued above).
    # An inbound attachment with a surviving `external_url` (the original
    # provider link) has a real fallback -- same as if the download-and-
    # rehost step had failed at ingest time in the first place, per
    # MediaDownloadService's own "caller falls back to external_url"
    # contract. An agent-uploaded (outbound) attachment has no such
    # provider URL to fall back to, so that case still 500s, but loudly
    # logged now instead of a bare Rails error page either way.
    Rails.logger.error("inbox-api: PublicAttachmentsController failed to read attachment #{attachment&.id}: #{e.class} #{e.message}")
    if attachment&.external_url.present?
      redirect_to attachment.external_url, allow_other_host: true
    else
      render json: { success: false, error: { message: "file unavailable" } }, status: :internal_server_error
    end
  end

  private

  def verified_attachment_id
    Rails.application.message_verifier(TOKEN_PURPOSE).verify(params[:token])
  end
end
