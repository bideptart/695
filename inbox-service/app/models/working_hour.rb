# Trimmed from Floatchat-web-app's app/models/working_hour.rb. Chatwoot's
# real model, `account_id` -> `company_uuid`. One row per (inbox,
# day_of_week); `Inbox#create_default_working_hours` seeds all 7 on
# inbox creation (Sun/Sat closed_all_day, Mon-Fri 9:00-17:00 open).
#
# `closed_all_day` and `open_all_day` are mutually exclusive flags for
# the two edge cases where hour/minute fields don't apply; when neither
# is set, open_hour/open_minutes/close_hour/close_minutes describe the
# day's single open window.
class WorkingHour < ApplicationRecord
  self.table_name = "working_hours"

  belongs_to :inbox

  validates :company_uuid, presence: true
  validates :day_of_week, presence: true, inclusion: { in: 0..6 }

  validates :open_hour, :open_minutes, presence: true, unless: -> { closed_all_day? || open_all_day? }
  validates :close_hour, :close_minutes, presence: true, unless: -> { closed_all_day? || open_all_day? }
  validates :open_hour, :close_hour, inclusion: { in: 0..23 }, allow_nil: true
  validates :open_minutes, :close_minutes, inclusion: { in: 0..59 }, allow_nil: true

  validate :close_after_open
  validate :open_all_day_and_closed_all_day_mutually_exclusive

  # Chatwoot: WorkingHour.today(inbox) — the row for the inbox's current
  # day of week, evaluated in the inbox's own timezone (not the server's
  # or the UTC default), since "today"/"now" for out-of-office purposes
  # means the inbox owner's local day.
  def self.today(inbox)
    inbox.working_hours.find_by(day_of_week: Time.zone.now.in_time_zone(inbox.timezone).to_date.wday)
  end

  # @param time [Time] already expected to be in the inbox's timezone.
  def open_at?(time)
    return false if closed_all_day?
    return true if open_all_day?

    opens_at = time.change(hour: open_hour, min: open_minutes)
    closes_at = time.change(hour: close_hour, min: close_minutes)
    time.between?(opens_at, closes_at)
  end

  def open_now?
    open_at?(Time.zone.now.in_time_zone(inbox.timezone))
  end

  def closed_now?
    !open_now?
  end

  private

  def close_after_open
    return if closed_all_day? || open_all_day?
    return if open_hour.blank? || open_minutes.blank? || close_hour.blank? || close_minutes.blank?

    opens_at = open_hour * 60 + open_minutes
    closes_at = close_hour * 60 + close_minutes
    errors.add(:close_hour, "must be after open time") if closes_at <= opens_at
  end

  def open_all_day_and_closed_all_day_mutually_exclusive
    return unless open_all_day? && closed_all_day?

    errors.add(:base, "cannot be both open_all_day and closed_all_day")
  end
end
