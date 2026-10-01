# Phase 7, task #8 — a named, company-scoped, saved list of actions an
# agent can run against a conversation in one click (Chatwoot's real
# Macro). Execution is MacroExecutionService, not this model — this is
# just the CRUD-managed definition, matching how CustomFilter only
# stores a `query` payload while ConversationFilterService executes it.
#
# `actions` — jsonb array of `{"action_name" => ..., "action_params" =>
# {...}}` hashes. Validated shape-only (an array of hashes each with a
# known action_name) — MacroExecutionService::SUPPORTED_ACTIONS is the
# single source of truth for what's dispatchable, referenced here too
# so an invalid macro can't be saved in the first place.
class Macro < ApplicationRecord
  self.table_name = "macros"

  validates :company_uuid, presence: true
  validates :name, presence: true
  validate :actions_are_well_formed

  private

  def actions_are_well_formed
    return if actions.blank?

    unless actions.is_a?(Array)
      errors.add(:actions, "must be an array")
      return
    end

    actions.each_with_index do |action, index|
      unless action.is_a?(Hash) && action["action_name"].present?
        errors.add(:actions, "entry #{index} must be a hash with an action_name")
        next
      end

      unless MacroExecutionService::SUPPORTED_ACTIONS.include?(action["action_name"])
        errors.add(:actions, "entry #{index} has an unknown action_name: #{action['action_name']}")
      end
    end
  end
end
