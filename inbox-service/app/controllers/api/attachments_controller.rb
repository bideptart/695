# Explicit file-serving endpoint, standing in for Rails' own
# `rails_blob_url`/ActiveStorage redirect controllers — see
# `Attachment#file_url` and `config/application.rb` for why those aren't
# used directly in this api_only app. Scoped by `company_uuid` through the
# owning message the same way every other resource in this service is.
class Api::AttachmentsController < Api::BaseController
  def download
    attachment = Attachment.where(company_scope).find(params[:id])
    return render(json: { success: false, error: { message: "no file attached" } }, status: :not_found) unless attachment.file.attached?

    send_data attachment.file.download, filename: attachment.file.filename.to_s, type: attachment.file.content_type, disposition: "inline"
  end
end
