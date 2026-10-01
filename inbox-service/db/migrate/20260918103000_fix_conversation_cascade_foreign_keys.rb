# Fixes DELETE /api/inboxes/:id (Api::InboxesController#destroy ->
# @inbox.destroy) 500ing with a PG::ForeignKeyViolation, e.g.:
#
#   ActiveRecord::InvalidForeignKey (PG::ForeignKeyViolation: ERROR: update
#   or delete on table "conversations" violates foreign key constraint
#   "fk_rails_97fe12b0fc" on table "conversation_labels" DETAIL: Key
#   (id)=(41) is still referenced from table "conversation_labels".)
#
# Root cause: `conversations -> inboxes` and `messages -> conversations`
# both already cascade at the DB level (on_delete: :cascade), so Postgres
# deletes conversations/messages itself as part of the single DELETE
# statement -- it never goes through ActiveRecord, so none of the models'
# `dependent: :destroy` associations ever run. Any FK that points at a
# conversations or messages row without its OWN on_delete behavior then
# blocks the whole transaction (and rolls back the entire inbox delete).
#
# This migration adds the missing on_delete behavior to every such FK.
# Join/audit rows that should simply vanish along with their conversation
# get :cascade. `messages.in_reply_to_message_id` (self-referencing) and
# `csat_survey_responses.message_id` get :nullify instead -- a reply
# shouldn't be force-deleted just because the message it quoted was, and a
# CSAT response shouldn't vanish (or block) just because the *message* it
# was attached to was removed independently of the conversation
# (Api::Conversations::MessagesController#destroy hits this same FK, not
# just a full inbox wipe) -- csat_survey_responses already declares
# `belongs_to :message, optional: true`, so nullify is safe there.
class FixConversationCascadeForeignKeys < ActiveRecord::Migration[7.1]
  def change
    remove_foreign_key :conversation_labels, :conversations
    add_foreign_key :conversation_labels, :conversations, on_delete: :cascade

    remove_foreign_key :conversation_participants, :conversations
    add_foreign_key :conversation_participants, :conversations, on_delete: :cascade

    remove_foreign_key :csat_survey_responses, :conversations
    add_foreign_key :csat_survey_responses, :conversations, on_delete: :cascade

    remove_foreign_key :csat_survey_responses, :messages
    add_foreign_key :csat_survey_responses, :messages, on_delete: :nullify

    remove_foreign_key :mentions, :conversations
    add_foreign_key :mentions, :conversations, on_delete: :cascade

    remove_foreign_key :sla_sessions, :conversations
    add_foreign_key :sla_sessions, :conversations, on_delete: :cascade

    # Transitively needed: once sla_sessions -> conversations cascades,
    # deleting a conversation cascade-deletes its sla_sessions rows too,
    # which would then hit this exact same bug one level down.
    remove_foreign_key :sla_metric_logs, :sla_sessions
    add_foreign_key :sla_metric_logs, :sla_sessions, on_delete: :cascade

    # Same class of transitive bug: messages already cascades from
    # conversations, so an attachment on a to-be-deleted message needs its
    # own cascade too.
    remove_foreign_key :attachments, :messages
    add_foreign_key :attachments, :messages, on_delete: :cascade

    remove_foreign_key :messages, :messages, column: :in_reply_to_message_id
    add_foreign_key :messages, :messages, column: :in_reply_to_message_id, on_delete: :nullify
  end
end
