# Plain join table replacing Chatwoot's acts-as-taggable-on-based tagging
# for this scaffold — see label.rb for why.
class ConversationLabel < ApplicationRecord
  self.table_name = "conversation_labels"

  belongs_to :conversation
  belongs_to :label

  validates :label_id, uniqueness: { scope: :conversation_id }

  after_create_commit :refresh_cached_label_list, :create_added_activity
  after_destroy_commit :refresh_cached_label_list, :create_removed_activity

  private

  def refresh_cached_label_list
    conversation.update_column(:cached_label_list, conversation.labels.pluck(:title).join(", "))
  end

  # Chatwoot: ActivityMessageHandler#label_updated -> #create_label_activity,
  # adapted. Chatwoot batches every label added/removed in one contact/
  # conversation save into a single diffed activity message (old list vs.
  # new list); that doesn't fit here because add_label/remove_label are
  # separate endpoint calls, one label at a time (see
  # Api::ConversationsController#add_label/#remove_label and the task
  # brief this was built from) — so this posts one activity message per
  # add/remove, at the same granularity the underlying API calls happen
  # at. Actor pattern matches Conversation's own assignee/priority/status
  # activity messages: whoever's Current.user_name is at write time,
  # falling back to "System" (e.g. a webhook/system context with no
  # authenticated agent).
  def create_added_activity
    actor = Current.user_name.presence || "System"
    conversation.create_activity_message!("#{actor} added #{label.title}")
  end

  def create_removed_activity
    actor = Current.user_name.presence || "System"
    conversation.create_activity_message!("#{actor} removed #{label.title}")
  end
end
