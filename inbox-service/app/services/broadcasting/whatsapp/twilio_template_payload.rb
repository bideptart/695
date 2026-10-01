# Converts Meta-style template components (our admin form shape) into a
# Twilio Content API `types` object for create/submit.
module Broadcasting
  module Whatsapp
    module TwilioTemplatePayload
      module_function

      def components_to_types(components)
        list = Array(components)
        header = list.find { |c| c["type"].to_s.upcase == "HEADER" || c[:type].to_s.upcase == "HEADER" }
        body = list.find { |c| c["type"].to_s.upcase == "BODY" || c[:type].to_s.upcase == "BODY" }
        footer = list.find { |c| c["type"].to_s.upcase == "FOOTER" || c[:type].to_s.upcase == "FOOTER" }
        buttons_group = list.find { |c| c["type"].to_s.upcase == "BUTTONS" || c[:type].to_s.upcase == "BUTTONS" }
        buttons = Array(buttons_group && (buttons_group["buttons"] || buttons_group[:buttons]))

        body_text = (body && (body["text"] || body[:text])).to_s
        raise ArgumentError, "Template body text is required" if body_text.blank?

        header_format = header && (header["format"] || header[:format]).to_s.upcase
        media_url = header && (header["example"] || header[:example] || header["mediaUrl"] || header[:mediaUrl])

        if buttons.any? { |b| %w[URL PHONE_NUMBER].include?((b["type"] || b[:type]).to_s.upcase) }
          {
            "twilio/call-to-action" => {
              body: body_text,
              actions: buttons.filter_map { |b| map_cta_action(b) },
            }.tap { |h| h[:footer] = footer_text(footer) if footer_text(footer).present? },
          }
        elsif buttons.any? { |b| (b["type"] || b[:type]).to_s.upcase == "QUICK_REPLY" }
          {
            "twilio/quick-reply" => {
              body: body_text,
              actions: buttons.filter_map { |b| map_quick_reply(b) },
            }.tap { |h| h[:footer] = footer_text(footer) if footer_text(footer).present? },
          }
        elsif %w[IMAGE VIDEO DOCUMENT].include?(header_format)
          media_key = header_format.downcase
          {
            "twilio/media" => {
              body: body_text,
              media_key => Array(media_url).flatten.compact.first,
            }.compact,
          }
        else
          text_body = body_text
          if header_format == "TEXT"
            header_text = header["text"] || header[:text]
            text_body = "#{header_text}\n#{body_text}" if header_text.present?
          end
          text_body = "#{text_body}\n#{footer_text(footer)}" if footer_text(footer).present?
          { "twilio/text" => { body: text_body } }
        end
      end

      def example_variables(components)
        body = Array(components).find { |c| c["type"].to_s.upcase == "BODY" || c[:type].to_s.upcase == "BODY" }
        examples = body&.dig("example", "body_text", 0) || body&.dig(:example, :body_text, 0) || []
        vars = {}
        Array(examples).each_with_index do |example, idx|
          vars[(idx + 1).to_s] = example.to_s.presence || "example#{idx + 1}"
        end
        vars
      end

      def map_cta_action(button)
        type = (button["type"] || button[:type]).to_s.upcase
        text = button["text"] || button[:text]
        case type
        when "URL"
          { type: "URL", title: text, url: button["url"] || button[:url] || button["value"] || button[:value] }
        when "PHONE_NUMBER"
          {
            type: "PHONE_NUMBER",
            title: text,
            phone: button["phone_number"] || button[:phone_number] || button["value"] || button[:value],
          }
        end
      end

      def map_quick_reply(button)
        return unless (button["type"] || button[:type]).to_s.upcase == "QUICK_REPLY"

        { type: "QUICK_REPLY", title: button["text"] || button[:text] }
      end

      def footer_text(footer)
        return nil if footer.blank?

        footer["text"] || footer[:text]
      end
    end
  end
end
