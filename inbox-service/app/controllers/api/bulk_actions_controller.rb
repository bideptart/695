# Chatwoot: Api::V1::Accounts::BulkActionsController (`POST
# /accounts/:id/bulk_actions`, `type: 'Conversation'`). This service only
# ever bulk-acts on conversations (no bulk contact actions in scope), so
# there's no `type` discriminator here — the action is just
# `POST /api/bulk_actions`.
#
# Param shape (see README's API surface section for the authoritative
# version):
#   {
#     conversation_ids: [1, 2, 3],          # this service's own primary
#                                            # `id` (not display_id) — the
#                                            # same identifier every
#                                            # single-conversation endpoint
#                                            # keys off (Api::ConversationsController#set_conversation)
#     fields: {
#       status: "resolved",                 # optional — direct status set,
#                                            # same semantics as
#                                            # PATCH .../status with an
#                                            # explicit `status` (no
#                                            # implicit toggle in bulk)
#       snoozed_until: "2026-09-10T10:00:00Z", # optional, only meaningful
#                                            # alongside status: "snoozed"
#                                            # (Conversation#ensure_snooze_until_reset
#                                            # clears it otherwise, same as
#                                            # the single-conversation path)
#       assignee_uuid: "...",               # optional — blank/"" unassigns,
#                                            # same as Conversation#assign_agent!
#       assignee_name: "...",               # optional — words the assignee
#                                            # activity message, same as
#                                            # Api::Conversations::AssignmentsController
#       team_id: 5,                         # optional — blank/nil clears
#                                            # team, same as #assign_team!
#     },
#     add_labels: ["billing", "vip"],       # optional — label ids
#                                            # (Label#id, matching the
#                                            # single add_label/:label_id
#                                            # route's param), not titles
#     remove_labels: ["spam"],              # optional — label ids
#   }
#
# Every one of these is independent and optional — a request can carry
# just `fields`, just `add_labels`/`remove_labels`, or both. Every update
# is scoped to `company_scope` via the `conversation_ids` lookup below, so
# a conversation_id outside the caller's company is silently excluded
# (never touched), not a 404 for the whole batch. No job queue exists in
# this build (same documented deviation as everywhere else — see
# README's "No Sidekiq" note), so this loops server-side, synchronously.
# Every per-conversation update reuses the exact same model/association
# methods the single-conversation endpoints call
# (Conversation#assign_agent!/#assign_team!, direct status/snoozed_until
# writes, ConversationLabel.find_or_create_by!/.destroy_all) so the same
# activity messages (assignee/team/status/label — see Conversation and
# ConversationLabel) fire for free, with no duplicated logic here.
class Api::BulkActionsController < Api::BaseController
  def create
    conversations = Conversation.where(company_scope).where(id: Array(params[:conversation_ids]))

    conversations.find_each do |conversation|
      apply_fields!(conversation)
      apply_labels!(conversation)
    end

    render_success(nil)
  end

  private

  def fields
    return @fields if defined?(@fields)

    @fields = params[:fields].present? ? params.require(:fields).permit(:status, :snoozed_until, :assignee_uuid, :assignee_name, :team_id) : {}
  end

  def apply_fields!(conversation)
    apply_status!(conversation)
    apply_assignee!(conversation)
    apply_team!(conversation)
  end

  def apply_status!(conversation)
    return unless fields[:status].present?

    conversation.status = fields[:status]
    conversation.snoozed_until = parse_date_time(fields[:snoozed_until]) if fields[:snoozed_until].present?
    conversation.save!
    EventPublisher.conversation_status_changed(conversation)
    # Phase 7, task #6 — outbound webhook fan-out (see
    # WebhookDeliveryService's header comment).
    WebhookDeliveryService.deliver(
      "conversation_status_changed",
      { id: conversation.id, uuid: conversation.uuid, status: conversation.status },
      company_uuid: conversation.company_uuid, inbox_id: conversation.inbox_id
    )
  end

  def apply_assignee!(conversation)
    return unless fields.key?(:assignee_uuid)

    conversation.assign_agent!(fields[:assignee_uuid], target_name: fields[:assignee_name])
  end

  def apply_team!(conversation)
    return unless fields.key?(:team_id)

    team = fields[:team_id].present? ? Team.where(company_scope).find(fields[:team_id]) : nil
    conversation.assign_team!(team)
  end

  def apply_labels!(conversation)
    Array(params[:add_labels]).each do |label_id|
      label = Label.where(company_scope).find(label_id)
      ConversationLabel.find_or_create_by!(conversation: conversation, label: label)
    end

    return if Array(params[:remove_labels]).empty?

    ConversationLabel.where(conversation: conversation, label_id: Array(params[:remove_labels])).destroy_all
  end

  # Chatwoot: DateRangeHelper#parse_date_time, same trimmed-to-snoozed_until
  # behavior as Api::ConversationsController's own copy — bad/blank input
  # is "no snooze time", not a 422.
  def parse_date_time(value)
    Time.zone.parse(value.to_s)
  rescue ArgumentError, TypeError
    nil
  end
end
