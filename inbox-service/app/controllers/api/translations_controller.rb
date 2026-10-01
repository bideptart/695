class Api::TranslationsController < Api::BaseController
  # GET /api/translation/status -- lets the frontend hide the message
  # "Translate" option when no provider key is set on this server (see
  # MessageTranslationService). The provider name is not secret.
  def status
    render_success({ configured: MessageTranslationService.configured?,
                     provider: MessageTranslationService.provider })
  end
end
