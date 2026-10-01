# Submission endpoint for CsatSurveyService's survey (see its header
# comment for the trigger side). Deliberately modeled on
# Api::WebhooksController, NOT Api::BaseController: a CSAT rating is
# submitted by the end-customer clicking a rating link/widget in their
# inbox/chat, not by an authenticated UCASS agent, so it cannot require
# the default-api bearer token every other `/api/*` route needs
# (ApplicationController#authenticate_request!) — there is no such thing
# as "the customer's token" in this build (plan §3a: Users are
# default-api agents; Contacts, this endpoint's real caller, are owned by
# contact-api and have no session/token concept here at all).
#
# This is a real, currently-unaddressed architectural gap, not something
# papered over: an unauthenticated POST that only requires guessing a
# conversation_id (an auto-incrementing bigint) can currently write a
# CSAT response for ANY conversation, from anywhere. Chatwoot's own
# public-facing CSAT link embeds a `Conversation#uuid`-derived token in
# the survey URL/email (its `csat_survey` widget route resolves by a
# non-guessable identifier, not the sequential id), which is the
# right fix here too — but this service doesn't yet expose survey
# messages by conversation UUID to an external caller, and building that
# whole "customer-facing token" layer is out of scope for this pass (the
# brief explicitly calls this out as a gap to document, not silently
# solve). Until a real customer-facing auth/token layer exists:
#   - This is reachable without a bearer token, same trust tier as
#     Api::WebhooksController.
#   - `conversation_id` is the only lookup key, exactly as sequential and
#     guessable as every other conversation id in this API.
# A follow-up should route this through `conversation.uuid` (already a
# unique, non-sequential column) at minimum, and ideally a one-time
# survey-response token minted when CsatSurveyService sends the message,
# the same way Chatwoot's widget_response_token guards its own public
# CSAT endpoint.
class Api::CsatResponsesController < ActionController::API
  rescue_from ActiveRecord::RecordNotFound, with: -> { render json: { success: false, error: { message: "not found" } }, status: :not_found }
  rescue_from ActiveRecord::RecordInvalid, with: ->(e) { render json: { success: false, error: { message: e.record.errors.full_messages.join(", ") } }, status: :unprocessable_entity }

  # POST /api/conversations/:conversation_id/csat_response
  # body: { rating: 1..5, feedback_message: "..." (optional) }
  #
  # find_or_initialize_by rather than create!, so a customer correcting
  # their own rating (submitting twice) updates the one row the unique
  # index on conversation_id allows instead of raising. `message:` is
  # resolved best-effort to the most recent input_csat survey message on
  # the conversation — nil if none is found (e.g. csat_survey_enabled was
  # turned on after the conversation resolved, or the survey message was
  # since deleted): the response is still recorded, just without a
  # message_id to point at.
  def create
    conversation = Conversation.find(params[:conversation_id])
    survey_message = latest_survey_message(conversation)
    response = CsatSurveyResponse.find_or_initialize_by(conversation: conversation)
    response.assign_attributes(
      message: survey_message,
      rating: params.require(:rating),
      feedback_message: params[:feedback_message],
    )
    response.save!
    attach_response_to_survey_message!(survey_message, response)

    render json: { success: true, data: response.as_json }, status: :created
  end

  private

  def latest_survey_message(conversation)
    conversation.messages.template.where(content_type: "input_csat").order(created_at: :desc).first
  end

  # Agent-side visibility fix: recording the CsatSurveyResponse row alone
  # left the submitted rating/feedback invisible in the conversation
  # thread itself — the survey message (`message`, resolved above) just
  # sat there forever showing its original question text
  # ("How would you rate this conversation?"/whatever the inbox's
  # csat_config overrides it to), even after the customer answered it.
  # Mirrors real Chatwoot: the SAME message is updated in place with the
  # answer rather than a new message being created, so the thread reads
  # "<question> -> <rating>/<feedback>" as one bubble, exactly where the
  # question was asked. lib/messenger/inbox-mappers.ts's mapMessage picks
  # these two keys back up as ConversationMessage#csatResponse; the
  # Contact panel's CSAT section (Conversation#csat_rating/#csat_feedback)
  # is unaffected — it reads off CsatSurveyResponse directly, not this
  # message. No-op when latest_survey_message found nothing (see its own
  # comment on `message:` above) -- the response is still recorded via
  # CsatSurveyResponse, just without anywhere in the thread to attach it.
  def attach_response_to_survey_message!(survey_message, response)
    return unless survey_message

    survey_message.update!(
      content_attributes: survey_message.content_attributes.merge(
        "csat_rating" => response.rating,
        "csat_feedback_message" => response.feedback_message,
      ),
    )

    # Publish a real-time update so the agent's dashboard refreshes the
    # survey bubble immediately without requiring a page reload. Without
    # this, the DB row is updated but the NATS/socket-api pipeline never
    # fires and the bubble stays in "Waiting for customer response..." state.
    EventPublisher.message_updated(survey_message)
  end
end
