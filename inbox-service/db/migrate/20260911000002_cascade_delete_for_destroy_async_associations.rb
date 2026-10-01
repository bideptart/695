# Fixes a real, reproducible bug: every `dependent: :destroy_async`
# association in this app (Conversation#messages, ContactInbox#conversations,
# Inbox#conversations/#contact_inboxes/#messages/#inbox_members/
# #working_hours, Channel::Whatsapp#whatsapp_message_templates) points at a
# child table whose foreign key was added with no ON DELETE behavior
# (Postgres default: RESTRICT). `dependent: :destroy_async` does NOT
# delete the children before the parent row's own DELETE runs -- it just
# enqueues an ActiveJob (DestroyAssociationAsyncJob) to do that
# *separately*, then immediately proceeds to destroy the parent in the
# same call. With a plain RESTRICT foreign key, that parent DELETE fails
# immediately with PG::ForeignKeyViolation ("still referenced from table
# ...") the moment there's at least one child row -- confirmed directly
# against the running app: `Conversation.find(1).destroy` with messages
# present raised exactly this.
#
# Fix: let the database itself cascade the delete (ON DELETE CASCADE).
# This is what makes `dependent: :destroy_async` actually work in
# practice -- the DB removes the child rows synchronously as part of the
# same DELETE, so the parent's own destroy no longer needs to wait on
# anything async at all. The async job Rails still enqueues on top of
# this becomes a harmless no-op (nothing left to find/destroy by the time
# it runs).
class CascadeDeleteForDestroyAsyncAssociations < ActiveRecord::Migration[7.2]
  def change
    # Conversation#messages, dependent: :destroy_async
    remove_foreign_key :messages, :conversations
    add_foreign_key :messages, :conversations, on_delete: :cascade

    # Inbox#messages, dependent: :destroy_async
    remove_foreign_key :messages, :inboxes
    add_foreign_key :messages, :inboxes, on_delete: :cascade

    # ContactInbox#conversations, dependent: :destroy_async
    remove_foreign_key :conversations, :contact_inboxes
    add_foreign_key :conversations, :contact_inboxes, on_delete: :cascade

    # Inbox#conversations, dependent: :destroy_async
    remove_foreign_key :conversations, :inboxes
    add_foreign_key :conversations, :inboxes, on_delete: :cascade

    # Inbox#contact_inboxes, dependent: :destroy_async
    remove_foreign_key :contact_inboxes, :inboxes
    add_foreign_key :contact_inboxes, :inboxes, on_delete: :cascade

    # Inbox#inbox_members, dependent: :destroy_async
    remove_foreign_key :inbox_members, :inboxes
    add_foreign_key :inbox_members, :inboxes, on_delete: :cascade

    # Inbox#working_hours, dependent: :destroy_async
    remove_foreign_key :working_hours, :inboxes
    add_foreign_key :working_hours, :inboxes, on_delete: :cascade

    # Channel::Whatsapp#whatsapp_message_templates, dependent: :destroy_async
    remove_foreign_key :whatsapp_message_templates, :channel_whatsapp
    add_foreign_key :whatsapp_message_templates, :channel_whatsapp, on_delete: :cascade
  end
end
