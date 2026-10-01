# Ported verbatim (logic unchanged) from Floatchat-web-app's
# app/models/broadcasting/recurrable.rb. Generates the next occurrence of a
# recurring campaign as a brand-new row (via #dup) rather than rescheduling
# the same row, so each occurrence has its own independently trackable
# recipients/delivery stats.
module Broadcasting::Recurrable
  extend ActiveSupport::Concern

  def next_occurrence_at
    return nil if repeat_pattern.blank?

    zone = ActiveSupport::TimeZone[repeat_timezone.presence || "UTC"]
    base = scheduled_at.in_time_zone(zone)
    case repeat_pattern
    when "daily" then base + 1.day
    when "weekly" then base + 1.week
    when "monthly" then base + 1.month
    end
  end

  # Called at dispatch time (Broadcasting::Rcs::ScheduledDispatchService), not
  # at completion -- this avoids clock drift from async delivery
  # confirmations, and it's why pausing/cancelling a pending occurrence
  # transitively stops the whole series: a paused/cancelled campaign never
  # reaches this call.
  #
  # Idempotent: if a later occurrence already exists in this series, does
  # nothing -- safe to call more than once for the same campaign.
  def clone_for_next_occurrence
    return nil if next_occurrence_at.nil?

    with_lock do
      next_at = next_occurrence_at
      next nil unless next_at

      root_series_id = series_id || id
      next nil if self.class.where(series_id: root_series_id).where("scheduled_at > ?", scheduled_at).exists?

      update!(series_id: root_series_id) if series_id.nil?

      clone = dup
      clone.status = "scheduled"
      clone.scheduled_at = next_at
      clone.series_id = root_series_id
      reset_occurrence_lifecycle!(clone)
      clone.save!
      clone
    end
  end

  private

  # Column names/sets for send-lifecycle state -- introspects the model's
  # actual columns instead of hardcoding a field list, same as the
  # reference (this build currently only has RCS, but keeping this generic
  # means adding another recurring channel later needs no change here).
  #
  # total_count is a target/pre-send figure (like the reference's
  # total_recipients) -- excluded here so a clone doesn't display a
  # misleading 0 before BulkSendService recomputes it at actual dispatch time.
  def reset_occurrence_lifecycle!(clone)
    self.class.columns.each do |col|
      next if col.name == "total_count"

      if col.name.end_with?("_count") && col.type == :integer
        clone[col.name] = 0
      elsif %w[started_at completed_at cancelled_at].include?(col.name)
        clone[col.name] = nil
      end
    end
  end
end
