# Broadcasting > Email campaign. Thin port of Floatchat-web-app's
# Broadcasting::EmailCampaign (bc_email_campaigns) — inbox SMTP only,
# no moderation/billing in this pass. One-off scheduling IS supported
# (scheduled_at + the `scheduled`/`paused` statuses); recurring series
# (repeat_pattern/series_id) are not.
class EmailCampaign < ApplicationRecord
  self.table_name = "email_campaigns"

  STATUSES = {
    draft: "draft",
    scheduled: "scheduled",
    paused: "paused",
    queued: "queued",
    preparing: "preparing",
    sending: "sending",
    sent: "sent",
    failed: "failed",
    cancelled: "cancelled",
  }.freeze
  enum status: STATUSES, _prefix: true

  # Clock skew between the web process and the Sidekiq process means a job
  # can fire a hair before scheduled_at; anything inside this window counts
  # as due rather than being re-armed in a tight loop.
  SCHEDULE_DUE_TOLERANCE = 30.seconds

  # Floatchat's Scheduled tab folds paused into "scheduled" so pause doesn't
  # make the campaign disappear from the UI.
  WAITING_STATUSES = %w[scheduled paused].freeze

  belongs_to :inbox
  has_many :recipients, class_name: "EmailCampaignRecipient", dependent: :destroy, inverse_of: :email_campaign

  # Due campaigns for EmailCampaigns::ScheduledDispatchService / poller /
  # email_campaigns:dispatch_scheduled. Paused campaigns are intentionally
  # excluded: pause must stop the clock.
  scope :pending_schedule, -> { status_scheduled.where("scheduled_at <= ?", Time.current) }
  scope :waiting_to_send, -> { where(status: WAITING_STATUSES) }

  validates :company_uuid, presence: true
  validates :name, :from_name, :from_email, :subject, :body_html, presence: true
  validates :scheduled_at, presence: true, if: -> { status_scheduled? || status_paused? }
  validate :inbox_must_be_email_channel

  def sendable?
    status_draft? || status_failed?
  end

  def editable?
    status_draft? || status_scheduled? || status_paused?
  end

  def cancellable?
    status_scheduled? || status_paused? || status_queued? || status_preparing? || status_sending?
  end

  def pauseable?
    status_scheduled?
  end

  def resumable?
    status_paused?
  end

  def schedule_due?
    scheduled_at.blank? || scheduled_at <= Time.current + SCHEDULE_DUE_TOLERANCE
  end

  private

  def inbox_must_be_email_channel
    return if inbox.blank?
    return if inbox.channel_type == "Channel::Email"

    errors.add(:inbox_id, "must be an email inbox")
  end
end
