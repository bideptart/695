class TextCsatFlowService
  # Processes an incoming message to see if it should capture CSAT feedback.
  def self.active?(conversation)
    csat_message = conversation.messages.template.where(content_type: "input_csat").last
    return false unless csat_message

    response = CsatSurveyResponse.find_by(message_id: csat_message.id)
    return true if response.nil? || response.feedback_message.blank? || response.feedback_message == "__WAITING_FOR_TEXT__"

    false
  end

  def self.process!(conversation, text)
    return if text.blank?

    csat_message = conversation.messages.template.where(content_type: "input_csat").last
    return unless csat_message

    response = CsatSurveyResponse.find_by(message_id: csat_message.id)

    if response.nil?
      rating = text.strip.to_i
      if rating >= 1 && rating <= 5
        response = CsatSurveyResponse.create!(
          company_uuid: conversation.company_uuid,
          conversation_id: conversation.id,
          message_id: csat_message.id,
          rating: rating
        )
        attach_response_to_survey_message!(csat_message, response)
        send_follow_up_prompt(conversation)
      else
        send_invalid_rating_prompt(conversation)
      end
    elsif response.feedback_message.blank?
      normalized_text = text.strip.downcase
      if normalized_text == "/no"
        response.update!(feedback_message: "No feedback provided")
        attach_response_to_survey_message!(csat_message, response)
        send_thank_you(conversation)
      elsif normalized_text == "/yes"
        response.update!(feedback_message: "__WAITING_FOR_TEXT__")
        send_feedback_prompt(conversation)
      else
        send_invalid_yes_no_prompt(conversation)
      end
    elsif response.feedback_message == "__WAITING_FOR_TEXT__"
      response.update!(feedback_message: text.strip)
      attach_response_to_survey_message!(csat_message, response)
      send_thank_you(conversation)
    end
  end

  def self.attach_response_to_survey_message!(csat_message, response)
    csat_message.update!(
      content_attributes: csat_message.content_attributes.merge(
        "csat_rating" => response.rating,
        "csat_feedback_message" => response.feedback_message == "__WAITING_FOR_TEXT__" ? nil : response.feedback_message
      )
    )
    EventPublisher.message_updated(csat_message)
  end

  def self.send_follow_up_prompt(conversation)
    msg = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: "Thank you for the rating! Would you like to leave any additional feedback? Reply with /yes or /no."
    )
    EventPublisher.message_created(msg)
    MessageDeliveryJob.perform_later(conversation.inbox.channel, msg)
  end

  def self.send_invalid_yes_no_prompt(conversation)
    msg = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: "Please reply with /yes or /no."
    )
    EventPublisher.message_created(msg)
    MessageDeliveryJob.perform_later(conversation.inbox.channel, msg)
  end

  def self.send_feedback_prompt(conversation)
    msg = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: "Please write your feedback message:"
    )
    EventPublisher.message_created(msg)
    MessageDeliveryJob.perform_later(conversation.inbox.channel, msg)
  end

  def self.send_invalid_rating_prompt(conversation)
    msg = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: "Please reply with a valid number from 1 to 5."
    )
    EventPublisher.message_created(msg)
    MessageDeliveryJob.perform_later(conversation.inbox.channel, msg)
  end

  def self.send_thank_you(conversation)
    msg = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content: "Thank you for your feedback!"
    )
    EventPublisher.message_created(msg)
    MessageDeliveryJob.perform_later(conversation.inbox.channel, msg)
  end
end
