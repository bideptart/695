# Message-layer depth (Phase 6), task #6. Calls Google Cloud Translate's
# REST v2 API (simple API-key auth, no OAuth/service-account dance —
# the simplest of Google's two Translate auth modes, appropriate for a
# single server-side API key rather than a full GCP service account).
# Uses `faraday`, matching every other outbound HTTP call in this
# codebase (AuthenticationService, BandwidthSmsService, TwilioSmsService,
# the Whatsapp/Infobip/Telegram/Messenger *Service classes) rather than
# reaching for a new HTTP client gem.
#
# **Untested / placeholder credentials**, same documented caveat as every
# Phase 2/3 provider integration in this repo: `GOOGLE_TRANSLATE_API_KEY`
# is a blank placeholder in .env.example, nothing has been registered
# with Google Cloud, and this has never been exercised against the real
# API. Caching (content_attributes['translations'][target_language], see
# Api::Conversations::MessagesController#translate) means a bad/missing
# key fails loudly on first use per language rather than silently, and
# never re-attempts an already-cached language.
class GoogleTranslateService
  class TranslationError < StandardError; end

  BASE_URL = "https://translation.googleapis.com".freeze

  def initialize(api_key: ENV.fetch("GOOGLE_TRANSLATE_API_KEY", nil))
    @api_key = api_key
  end

  # @param text [String]
  # @param target_language [String] an ISO 639-1 code, e.g. "es", "fr"
  # @return [String] the translated text
  def translate(text:, target_language:)
    raise TranslationError, "GOOGLE_TRANSLATE_API_KEY is not configured" if api_key.blank?
    raise TranslationError, "target_language is required" if target_language.blank?

    response = connection.post("/language/translate/v2") do |req|
      req.params["key"] = api_key
      req.body = { q: text.to_s, target: target_language, format: "text" }
    end

    raise TranslationError, error_message(response) unless response.success?

    translation = response.body.dig("data", "translations", 0, "translatedText")
    raise TranslationError, "unexpected translate API response shape" if translation.blank?

    translation
  rescue Faraday::Error => e
    raise TranslationError, "Google Translate API error: #{e.message}"
  end

  private

  attr_reader :api_key

  def connection
    Faraday.new(url: BASE_URL) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def error_message(response)
    response.body.is_a?(Hash) ? (response.body.dig("error", "message") || "translation failed") : "translation failed"
  end
end
