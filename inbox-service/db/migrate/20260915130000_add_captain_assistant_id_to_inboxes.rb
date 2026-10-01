# frozen_string_literal: true

# Website-widget-consolidation Phase B -- the Inbox<->Captain-assistant
# relationship the generic AI trigger (Phase C) needs to answer "does
# THIS inbox have a Captain assistant attached, and which one" for ANY
# channel, not just Channel::WebWidget.
#
# Deliberately a plain bigint, NOT a real `belongs_to`/FK: captain-api's
# `captain_assistants` table lives in captain-api's own Postgres
# database (a fully separate service/database, confirmed via
# mcm-repos/captain-api/app/models/assistant.py), so there is no
# database-level foreign key this app could declare across that
# boundary -- exactly the same "trust as given, not a real FK" pattern
# already used for `assignee_uuid`/`contact_uuid`/`created_by_user_uuid`
# elsewhere on this model (see 20260909000011's header comment). The
# value stored here is captain-api's `captain_assistants.id`.
#
# nullable, no default -- the overwhelming majority of inboxes (every
# non-AI channel, and any Website inbox that hasn't opted into Captain)
# must keep working exactly as before with this column simply unset;
# see Api::WebhooksController::MESSAGE_CREATED trigger's `if:
# :captain_assistant_id?` guard for how "unset" == "do nothing".
class AddCaptainAssistantIdToInboxes < ActiveRecord::Migration[7.1]
  def change
    add_column :inboxes, :captain_assistant_id, :bigint
    add_index :inboxes, :captain_assistant_id
  end
end
