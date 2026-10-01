# Message-layer depth (Phase 6) — quoted replies / reply-to threading.
# A real self-referential FK rather than a content_attributes slot:
# in_reply_to_message_id is meant to be filtered/joined on
# (Api::Conversations::MessagesController#create validates the referenced
# message belongs to the same conversation, and it's cheaper to index and
# query as a column than to reach into jsonb for it). Nullable — most
# messages don't reply to anything. No FK-level dependent behavior is
# declared (no `on_delete`): a soft-deleted/destroyed parent message
# leaves a dangling in_reply_to_message_id on its replies rather than
# nullifying or cascading, matching how #destroy is a soft delete here
# anyway (see Api::Conversations::MessagesController#destroy) — the
# parent row itself survives.
class AddInReplyToMessageIdToMessages < ActiveRecord::Migration[7.1]
  def change
    add_column :messages, :in_reply_to_message_id, :bigint
    add_index :messages, :in_reply_to_message_id
    add_foreign_key :messages, :messages, column: :in_reply_to_message_id
  end
end
