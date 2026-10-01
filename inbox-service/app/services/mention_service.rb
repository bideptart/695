# Equivalent of Chatwoot's Messages::MentionService, flat-named per this
# service's Zeitwerk-avoidance convention (see RedisAlfred). Parses
# `(mention://user/<uuid>/<name>)`/`(mention://team/<id>/<name>)` links
# out of a private note's content — same markdown-link-style syntax the
# frontend's rich text editor already writes, so this is wire-compatible
# with an unmodified Chatwoot frontend. ::Conversations::UserMentionJob
# runs synchronously here instead of perform_later (no background job
# queue). Now also fires EventPublisher.notify_conversation_mention per
# mentioned user (Chatwoot: NOTIFICATION_TYPES[:conversation_mention],
# built by NotificationBuilder from the same MentionService there) --
# the "no Notification subsystem in this build" gap this comment used to
# flag is filled in by EventPublisher's notify_* methods now.
class MentionService
  USER_MENTION_PATTERN = %r{\(mention://user/([^/]+)/.+?\)}.freeze
  TEAM_MENTION_PATTERN = %r{\(mention://team/(\d+)/.+?\)}.freeze

  def initialize(message:)
    @message = message
  end

  def perform
    return unless valid_mention_message?

    validated_uuids = filter_mentioned_uuids_by_inbox
    return if validated_uuids.blank?

    validated_uuids.each { |uuid| upsert_mention!(uuid) }
    add_mentioned_users_as_participants(validated_uuids)
    notify_mentioned_users(validated_uuids)
  end

  private

  attr_reader :message

  def valid_mention_message?
    message.private? && message.content.present? && mentioned_uuids.present?
  end

  def mentioned_uuids
    user_uuids = message.content.scan(USER_MENTION_PATTERN).map(&:first)
    team_ids = message.content.scan(TEAM_MENTION_PATTERN).map(&:first)

    (user_uuids + expand_team_mentions_to_users(team_ids)).uniq
  end

  def expand_team_mentions_to_users(team_ids)
    return [] if team_ids.blank?

    TeamMember.joins(:team).where(teams: { id: team_ids, company_uuid: message.company_uuid }).pluck(:user_uuid)
  end

  def filter_mentioned_uuids_by_inbox
    mentioned_uuids & message.inbox.assignable_agent_uuids
  end

  def upsert_mention!(user_uuid)
    mention = message.conversation.mentions.find_by(user_uuid: user_uuid)
    if mention
      mention.update!(mentioned_at: Time.current)
    else
      message.conversation.mentions.create!(company_uuid: message.company_uuid, user_uuid: user_uuid, mentioned_at: Time.current)
    end
  end

  def add_mentioned_users_as_participants(user_uuids)
    user_uuids.each do |uuid|
      message.conversation.conversation_participants.find_or_create_by(user_uuid: uuid)
    end
  end

  def notify_mentioned_users(user_uuids)
    (user_uuids - [message.sender_uuid]).each do |uuid|
      EventPublisher.notify_conversation_mention(message.conversation, uuid)
    end
  end
end
