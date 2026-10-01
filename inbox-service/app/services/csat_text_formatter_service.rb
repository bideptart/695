class CsatTextFormatterService
  def self.format(message)
    content = message.content.to_s
    display_type = message.content_attributes["display_type"] || "emoji"

    instructions = if display_type == "star"
      "\n\nPlease reply with a number from 1 to 5 to rate your experience:\n1 ⭐️ - Poor\n5 ⭐️ - Excellent"
    else
      "\n\nPlease reply with a number from 1 to 5 to select an emoji:\n1 😞\n2 😕\n3 😐\n4 🙂\n5 🤩"
    end

    "#{content}#{instructions}"
  end
end
