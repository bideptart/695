# Picks the translation provider for Message#translate:
#   1. Google Cloud Translate, when GOOGLE_TRANSLATE_API_KEY is set
#   2. otherwise OpenAI, when OPENAI_API_KEY is set (same key as captain-api)
# When neither is set, `configured?` is false and the frontend hides the
# Translate option (GET /api/translation/status).
class MessageTranslationService
  class TranslationError < StandardError; end

  def self.provider
    if ENV["GOOGLE_TRANSLATE_API_KEY"].present?
      :google
    elsif OpenaiTranslateService.configured?
      :openai
    end
  end

  def self.configured?
    provider.present?
  end

  def translate(text:, target_language:)
    case self.class.provider
    when :google then GoogleTranslateService.new.translate(text: text, target_language: target_language)
    when :openai then OpenaiTranslateService.new.translate(text: text, target_language: target_language)
    else raise TranslationError, "No translation provider is configured"
    end
  rescue GoogleTranslateService::TranslationError, OpenaiTranslateService::TranslationError => e
    raise TranslationError, e.message
  end
end
