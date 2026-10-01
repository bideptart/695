# New model, no direct Floatchat-web-app equivalent to trim from (Chatwoot's
# real `CsatSurveyResponse` also carries `contact_id`/`assigned_agent_id`,
# both dropped here — see the migration's header comment). Backs
# `CsatSurveyService` (the trigger) and `Api::CsatResponsesController`
# (the submission endpoint). One row per conversation (unique index on
# conversation_id): a conversation gets at most one recorded CSAT
# response in this pass, matching real-world Chatwoot usage even though
# nothing here enforces "only after the survey message actually went
# out" at the DB level — the controller enforces that at the application
# layer instead (see its header comment).
class CsatSurveyResponse < ApplicationRecord
  self.table_name = "csat_survey_responses"

  belongs_to :conversation
  # Optional: see Api::CsatResponsesController#create for when a response
  # can be recorded without a resolved survey message to point at.
  belongs_to :message, optional: true

  validates :company_uuid, presence: true
  validates :conversation_id, presence: true, uniqueness: true
  validates :rating, presence: true, inclusion: { in: 1..5 }

  before_validation :set_company_uuid

  private

  def set_company_uuid
    self.company_uuid ||= conversation&.company_uuid
  end
end
