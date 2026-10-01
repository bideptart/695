# New table backing the CSAT-survey follow-up task: `Inbox#csat_survey_enabled`/
# `#csat_config` (jsonb: display_type/message/button_text/language/
# survey_rules) have been settable via the API since Phase 1 but nothing
# ever sent a survey or recorded a response — same "caught after the
# fact" shape as the greeting/out-of-office gap documented in README.md.
# Matches Chatwoot's real `csat_survey_responses` table (`account_id` ->
# `company_uuid`, `contact_id`/`assigned_agent_id` dropped — Contact
# lives in contact-api, not this service, and this pass doesn't need the
# agent-attribution column to record a rating), trimmed to what
# CsatSurveyService/the response endpoint actually need:
#   - conversation_id: which conversation this is for.
#   - message_id: the specific `template`/`input_csat` message the survey
#     went out as (nullable — see the response controller's header
#     comment for why a response can arrive without one resolved).
#   - rating (1-5), feedback_message (optional free text).
# One response per conversation, enforced with a unique index — matches
# Chatwoot's real-world behavior of a single CSAT prompt/response per
# resolved conversation (this pass doesn't send a follow-up survey on a
# conversation that gets reopened and resolved again).
class CreateCsatSurveyResponses < ActiveRecord::Migration[7.1]
  def change
    create_table :csat_survey_responses do |t|
      t.string :company_uuid, null: false
      t.bigint :conversation_id, null: false
      t.bigint :message_id
      t.integer :rating, null: false
      t.text :feedback_message
      t.timestamps
    end
    add_index :csat_survey_responses, :conversation_id, unique: true
    add_index :csat_survey_responses, :company_uuid
    add_foreign_key :csat_survey_responses, :conversations
    add_foreign_key :csat_survey_responses, :messages
  end
end
