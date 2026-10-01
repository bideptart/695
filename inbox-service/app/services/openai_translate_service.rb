# Translates message text with OpenAI's Chat Completions API. Uses the
# same OPENAI_API_KEY captain-api already runs on, so Translate works
# without a separate Google Cloud Translate key. Faraday, like every
# other outbound HTTP call in this service.
class OpenaiTranslateService
  class TranslationError < StandardError; end

  BASE_URL = "https://api.openai.com".freeze
  DEFAULT_MODEL = "gpt-4o-mini".freeze

  def self.configured?
    ENV["OPENAI_API_KEY"].present?
  end

  def initialize(api_key: ENV.fetch("OPENAI_API_KEY", nil),
                 model: ENV["OPENAI_TRANSLATE_MODEL"].presence || DEFAULT_MODEL)
    @api_key = api_key
    @model = model
  end

  # @param text [String]
  # @param target_language [String] an ISO 639-1 code, e.g. "es", "fr"
  # @return [String] the translated text
  def translate(text:, target_language:)
    raise TranslationError, "OPENAI_API_KEY is not configured" if api_key.blank?
    raise TranslationError, "target_language is required" if target_language.blank?
    return text.to_s if text.to_s.strip.empty?

    response = connection.post("/v1/chat/completions") do |req|
      req.headers["Authorization"] = "Bearer #{api_key}"
      req.body = {
        model: model,
        temperature: 0,
        messages: [
          { role: "system", content: system_prompt(target_language) },
          { role: "user", content: text.to_s }
        ]
      }
    end

    raise TranslationError, error_message(response) unless response.success?

    translation = response.body.dig("choices", 0, "message", "content").to_s.strip
    raise TranslationError, "unexpected OpenAI response shape" if translation.blank?

    translation
  rescue Faraday::Error => e
    raise TranslationError, "OpenAI API error: #{e.message}"
  end

  private

  attr_reader :api_key, :model

  def system_prompt(target_language)
    "You are a translation engine. Translate the user's message into the language " \
      "with ISO 639-1 code \"#{target_language}\". Reply with only the translated text -- " \
      "no quotes, notes or explanations. Keep formatting, emoji, URLs, numbers and names " \
      "unchanged. If the message is already in that language, return it unchanged."
  end

  def connection
    Faraday.new(url: BASE_URL, request: { timeout: 30, open_timeout: 10 }) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end

  def error_message(response)
    return "translation failed" unless response.body.is_a?(Hash)

    response.body.dig("error", "message") || "translation failed"
  end
end
