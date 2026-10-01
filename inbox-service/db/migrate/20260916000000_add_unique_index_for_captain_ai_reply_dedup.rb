# frozen_string_literal: true

# Website-widget-consolidation Step 10 -- CaptainAiReplyJob's own
# idempotency guard (`return if conversation.messages.where(
# in_reply_to_message_id: message.id).exists?`, added in Phase C) is a
# plain check-then-create: nothing stops two concurrent executions of
# the SAME job (a Sidekiq retry racing the original attempt, e.g. after
# a worker restart mid-flight, or in principle a duplicate enqueue) from
# both passing that `.exists?` check before either has created its
# reply row, producing two AI replies for one incoming message. Found by
# code+schema inspection while verifying Step 10 live
# (index_messages_on_in_reply_to_message_id was a plain, non-unique
# index) -- this migration closes the actual race at the only place
# that can enforce it under concurrency: the database.
#
# Scoped to `sender_type = 'agent_bot'` rather than a plain unique index
# on the column, because `in_reply_to_message_id` is also a real,
# user-facing field (see Api::Conversations::MessagesController's
# `permitted[...:in_reply_to_message_id]`) -- a human agent replying to
# the same original message twice must keep working. The invariant this
# migration actually enforces is narrower and specific to the AI path:
# "at most one agent_bot-authored message may reference a given
# in_reply_to_message_id" -- which is exactly, and only, what
# CaptainAiReplyJob needs.
class AddUniqueIndexForCaptainAiReplyDedup < ActiveRecord::Migration[7.1]
  disable_ddl_transaction!

  def change
    remove_index :messages, :in_reply_to_message_id, name: "index_messages_on_in_reply_to_message_id"

    add_index :messages, :in_reply_to_message_id,
      unique: true,
      where: "sender_type = 'agent_bot'",
      name: "index_messages_on_in_reply_to_message_id_agent_bot",
      algorithm: :concurrently
  end
end
