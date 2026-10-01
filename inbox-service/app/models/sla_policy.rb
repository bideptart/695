# New model -- SLA (Service Level Agreement) policies, adapted from
# Chatwoot's real SlaPolicy (`account_id` -> `company_uuid`, same
# substitution as everywhere else in this schema). Conversations already
# carried an inert `sla_policy_id` column (see Conversation's header
# comment) -- this is the "wired up later" referenced there.
#
# Each of the three thresholds (seconds) is independently nullable: a
# blank threshold means that particular SLA dimension isn't tracked for
# this policy (e.g. a policy that only cares about first response time
# leaves next_response_time_threshold/resolution_time_threshold blank).
# At least one must be present, or the policy tracks nothing at all --
# see #at_least_one_threshold_present below.
#
# `only_during_business_hours`: in real Chatwoot, when this flag is on,
# every threshold's elapsed-time math excludes time outside the inbox's
# working hours (a "9-5 Mon-Fri" policy's 1-hour FRT threshold doesn't
# start counting down at 6pm Friday and silently breach over the
# weekend). That business-hours-aware duration arithmetic is a real
# feature this pass does NOT build -- `bin/rails sla:evaluate`
# (lib/tasks/sla.rake) always measures plain wall-clock elapsed time
# regardless of this flag's value. The column exists and is settable so
# a policy's shape matches Chatwoot's real one and a future pass can wire
# in the actual business-hours math without another migration, but
# setting it true today changes nothing about how breaches are detected.
# A real, deliberate simplification -- flagged here and in the rake
# task's own comment, not silently ignored.
class SlaPolicy < ApplicationRecord
  self.table_name = "sla_policies"

  has_many :conversations, dependent: :nullify
  has_many :sla_sessions, dependent: :destroy

  validates :company_uuid, presence: true
  validates :name, presence: true
  validate :at_least_one_threshold_present

  private

  def at_least_one_threshold_present
    return if first_response_time_threshold.present? || next_response_time_threshold.present? || resolution_time_threshold.present?

    errors.add(:base, "at least one of first_response_time_threshold, next_response_time_threshold, resolution_time_threshold must be present")
  end
end
