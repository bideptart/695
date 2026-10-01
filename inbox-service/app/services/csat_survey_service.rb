# Equivalent of Chatwoot's `Csat::SurveySendService` (the trigger side —
# `Conversations::ActionsController#update`/whatever fires when a
# conversation resolves in Chatwoot proper), flat-named per this
# service's Zeitwerk-avoidance convention (see RedisAlfred). Called from
# `Conversation#trigger_csat_survey`, an after_commit hooked the same way
# `#clear_waiting_since_on_resolve` is (see conversation.rb): only on a
# save that actually changes status to resolved.
#
# Gate, in order:
#   - `inbox.csat_survey_enabled?` — the existing, previously-inert flag.
#   - not already sent: checked by looking for an existing `template`/
#     `input_csat` message on the conversation (not by checking
#     CsatSurveyResponse — a survey can be sent and never answered, and
#     re-sending on every resolve/reopen/resolve cycle would spam the
#     contact).
#   - `csat_config['survey_rules']` (a label-based filter: `{operator,
#     values}`), if present. Chatwoot's own CSAT survey_rules only really
#     supports label-based targeting in practice, same scope kept here.
#     Deliberately NOT reusing ConversationFilterService directly — that
#     service builds a SQL WHERE fragment for filtering a Conversation
#     *scope*; this needs to evaluate a single already-loaded
#     conversation's labels in Ruby. Instead this mirrors its operator
#     semantics exactly: `contains` == ConversationFilterService's
#     "ILIKE ANY" (at least one label matches at least one value,
#     case-insensitive substring), `does_not_contain` == its
#     "NOT ILIKE ALL" negated the same way (true unless every value
#     matches some label) — see ConversationFilterService#operator_sql
#     for the SQL-side version of the same two operators. Any other
#     operator, or a blank survey_rules, is treated as "no filter" (survey
#     always eligible), matching Chatwoot's own fallback when
#     survey_rules is unset.
#
# Gap-audit fix (business-hours/CSAT-parity pass): #perform now also
# checks MessageWindowService#can_reply? after creating the survey
# message, and marks it `failed` (via MessageStatusUpdateService, same
# helper/error string Api::Conversations::MessagesController#deliver_to_channel!
# already uses for regular outgoing messages) when the channel's 24-hour
# window has closed -- previously this unconditionally tried to send a
# plain text CSAT message even on a WhatsApp conversation the provider
# would already reject.
#
# Still skipped by design (plan-scope decision, brief §1): the WhatsApp/
# Twilio CSAT template (HSM) re-engagement lifecycle — this build has no
# provider template management (see Channel::Whatsapp/
# Channel::WhatsappInfobip's header comments), so there is no approved
# template to fall back to once the window is closed; the survey is
# simply marked failed instead of silently vanishing.
class CsatSurveyService
  DEFAULT_SURVEY_MESSAGE = "Please rate this conversation".freeze
  CSAT_CONTENT_TYPE = "input_csat".freeze

  def initialize(conversation:)
    @conversation = conversation
  end

  def perform
    return unless should_send_survey?

    message = conversation.messages.create!(
      company_uuid: conversation.company_uuid,
      inbox_id: conversation.inbox_id,
      message_type: :template,
      content_type: CSAT_CONTENT_TYPE,
      content: survey_message,
      content_attributes: { display_type: conversation.inbox.csat_config["display_type"] || "emoji" },
    )

    # Gap fix: this used to unconditionally create the survey message
    # regardless of whether the channel could actually deliver it.
    # WhatsApp (Cloud API + Infobip) enforces a 24-hour customer-service
    # messaging window (see MessageWindowService) -- outside it, a plain
    # text/template message like this one is rejected by the provider.
    # Rather than let that doomed send happen silently, mark the message
    # failed up front with the same explanatory error
    # Api::Conversations::MessagesController#deliver_to_channel! already
    # uses for the exact same condition on regular outgoing messages, so
    # the survey is still visible in the conversation (never silently
    # dropped) but agents can see it never reached the customer. No
    # WhatsApp template/HSM re-engagement fallback here -- this build has
    # no template component/HSM sync (see Channel::Whatsapp/
    # Channel::WhatsappInfobip's header comments), so there is nothing to
    # fall back to yet.
    if MessageWindowService.new(conversation: conversation).can_reply?
      MessageDeliveryJob.perform_later(conversation.inbox.channel, message)
    else
      MessageStatusUpdateService.new(message, "failed", "outside the 24-hour messaging window").perform
    end

    message
  end

  private

  attr_reader :conversation

  def should_send_survey?
    return false unless conversation.inbox.csat_survey_enabled?
    return false if survey_already_sent?

    label_filter_passes?
  end

  def survey_already_sent?
    conversation.messages.template.where(content_type: CSAT_CONTENT_TYPE).exists?
  end

  def survey_message
    conversation.inbox.csat_config["message"].presence || DEFAULT_SURVEY_MESSAGE
  end

  def label_filter_passes?
    survey_rules = conversation.inbox.csat_config["survey_rules"]
    return true if survey_rules.blank?

    values = Array(survey_rules["values"]).map(&:to_s)
    return true if values.blank?

    case survey_rules["operator"].to_s
    when "contains"
      values.any? { |value| label_titles.any? { |title| title.include?(value.downcase) } }
    when "does_not_contain"
      values.none? { |value| label_titles.any? { |title| title.include?(value.downcase) } }
    else
      true
    end
  end

  def label_titles
    @label_titles ||= conversation.labels.pluck(:title).map(&:downcase)
  end
end
