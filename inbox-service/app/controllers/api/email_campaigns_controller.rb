# Broadcasting > Email campaigns. Thin port of Floatchat-web-app's
# Api::V1::Accounts::Broadcasting::EmailCampaignsController — create,
# send/schedule, pause/resume, list, recipients. No moderation or billing
# in this pass. Domain/SES sender verify is skipped: email inboxes are
# treated as verified for sending by default.
class Api::EmailCampaignsController < Api::BaseController
  before_action :set_campaign, only: %i[
    show update destroy send_campaign reschedule pause resume cancel recipients
  ]

  def index
    scope = EmailCampaign.where(company_scope).includes(:inbox).order(created_at: :desc)
    scope = scope.where.not(status: "draft") if params[:exclude_drafts] == "true"
    # Scheduled + paused haven't dispatched yet — Delivery Reports keeps
    # them out; the Scheduled page asks for status=scheduled (which also
    # returns paused, matching Floatchat's ScheduledCampaignsController).
    if params[:exclude_scheduled] == "true"
      scope = scope.where.not(status: EmailCampaign::WAITING_STATUSES)
    end
    if params[:status].present?
      scope = if params[:status] == "scheduled"
                scope.waiting_to_send
              else
                scope.where(status: params[:status])
              end
    end
    scope = scope.where("name ILIKE :q OR subject ILIKE :q", q: "%#{params[:q]}%") if params[:q].present?
    scope = scope.reorder(Arel.sql("scheduled_at ASC NULLS LAST")) if params[:status] == "scheduled"

    render_success(scope.map { |c| serialize(c) })
  end

  def show
    render_success serialize(@campaign)
  end

  def create
    campaign = EmailCampaign.new(
      campaign_params.merge(
        company_uuid: Current.company_uuid,
        created_by_user_uuid: Current.user_uuid,
      ),
    )
    apply_inbox_defaults!(campaign)
    campaign.save!
    render_success serialize(campaign), status: :created
  end

  def update
    unless @campaign.editable?
      return render json: { success: false, error: { message: "Only draft, scheduled, or paused campaigns can be updated" } },
                    status: :unprocessable_entity
    end

    @campaign.assign_attributes(campaign_params)
    apply_inbox_defaults!(@campaign)

    if (@campaign.status_scheduled? || @campaign.status_paused?) && @campaign.recipients_raw_changed?
      preview = EmailCampaigns::BulkSendService.new(campaign: @campaign)
      @campaign.total_recipients = preview.recipients.size
    end

    @campaign.save!
    render_success serialize(@campaign.reload)
  end

  def destroy
    unless @campaign.status_draft? || @campaign.status_cancelled? || @campaign.status_failed?
      return render json: { success: false, error: { message: "Only draft, cancelled, or failed campaigns can be deleted" } }, status: :unprocessable_entity
    end

    @campaign.destroy!
    head :no_content
  end

  # Dispatches the campaign, either immediately or at its own scheduled_at.
  # Both paths run the same pre-validation so a scheduled send can't sit in
  # the queue for hours only to fail at midnight on a missing SMTP inbox.
  #
  # `scheduled_at` may also be posted on this action (not only on create) so
  # a client that creates a draft then calls send_campaign in one flow can't
  # lose the time to a create/serialize round-trip.
  def send_campaign
    unless @campaign.sendable?
      return render json: { success: false, error: { message: "Campaign is not in a sendable state" } }, status: :unprocessable_entity
    end

    if params[:scheduled_at].present?
      parsed = parse_scheduled_at(params[:scheduled_at])
      if parsed.blank?
        return render json: { success: false, error: { message: "Invalid scheduled_at" } }, status: :unprocessable_entity
      end
      @campaign.scheduled_at = parsed
    end

    recipient_count = validate_for_dispatch!
    return if performed?

    scheduled_at = @campaign.scheduled_at
    if scheduled_at.present? && scheduled_at > Time.current
      @campaign.update!(status: "scheduled", total_recipients: recipient_count, scheduled_at: scheduled_at)
      enqueue_launch_at!(@campaign)
      return render_success({ message: "Campaign scheduled", campaign: serialize(@campaign.reload) })
    end

    # A scheduled_at already in the past means "send now" — keeping it would
    # only make the Scheduled page lie about when this went out.
    @campaign.update!(status: "queued", total_recipients: recipient_count, scheduled_at: nil)
    EmailCampaignLaunchJob.perform_later(@campaign.id)
    render_success({ message: "Campaign queued", campaign: serialize(@campaign.reload) })
  end

  # Moves an already-scheduled (or paused) campaign to a new time. The job
  # enqueued for the previous time is left alone on purpose:
  # EmailCampaignLaunchJob re-arms itself when it wakes up early / while
  # paused, so it no-ops instead of sending here.
  def reschedule
    unless @campaign.status_scheduled? || @campaign.status_paused?
      return render json: { success: false, error: { message: "Only scheduled or paused campaigns can be rescheduled" } },
                    status: :unprocessable_entity
    end

    scheduled_at = parse_scheduled_at(params[:scheduled_at])
    if scheduled_at.blank? || scheduled_at <= Time.current
      return render json: { success: false, error: { message: "A future date and time is required" } }, status: :unprocessable_entity
    end

    # Reschedule from paused also un-pauses — the new time is the user's
    # intent to send again.
    @campaign.update!(scheduled_at: scheduled_at, status: "scheduled")
    enqueue_launch_at!(@campaign)
    render_success({ message: "Campaign rescheduled", campaign: serialize(@campaign.reload) })
  end

  def pause
    unless @campaign.pauseable?
      return render json: { success: false, error: { message: "Only scheduled campaigns can be paused" } }, status: :unprocessable_entity
    end

    @campaign.update!(status: "paused")
    render_success({ message: "Campaign paused", campaign: serialize(@campaign) })
  end

  def resume
    unless @campaign.resumable?
      return render json: { success: false, error: { message: "Only paused campaigns can be resumed" } }, status: :unprocessable_entity
    end

    if @campaign.scheduled_at.blank? || @campaign.scheduled_at <= Time.current
      return render json: {
        success: false,
        error: { message: "This broadcast's scheduled time has already passed. Reschedule before resuming." },
      }, status: :unprocessable_entity
    end

    @campaign.update!(status: "scheduled")
    # The wait_until job that was sitting in Sidekiq may already have fired
    # while paused and exited — always enqueue a fresh one on resume.
    enqueue_launch_at!(@campaign)
    render_success({ message: "Campaign resumed", campaign: serialize(@campaign.reload) })
  end

  def cancel
    unless @campaign.cancellable?
      return render json: { success: false, error: { message: "Cannot cancel in current state" } }, status: :unprocessable_entity
    end

    @campaign.update!(status: "cancelled", cancelled_at: Time.current)
    render_success({ message: "Campaign cancelled", campaign: serialize(@campaign) })
  end

  def recipients
    recs = @campaign.recipients.order(created_at: :desc)
    render_success(recs.as_json)
  end

  # Email inboxes available as "From" for compose. Domain verification is
  # not required in this build — every email channel is treated as verified;
  # SMTP must still be enabled to actually send.
  def email_inboxes
    inboxes = Inbox.where(company_scope.merge(channel_type: "Channel::Email")).includes(:channel).order(:name)
    render_success(inboxes.filter_map { |inbox| serialize_email_inbox(inbox) })
  end

  private

  def set_campaign
    @campaign = EmailCampaign.where(company_scope).find(params[:id])
  end

  def campaign_params
    params.require(:email_campaign).permit(
      :name, :inbox_id, :recipients_raw, :from_name, :from_email, :reply_to,
      :subject, :body_html, :body_text, :scheduled_at,
    )
  end

  def enqueue_launch_at!(campaign)
    EmailCampaignLaunchJob.set(wait_until: campaign.scheduled_at).perform_later(campaign.id)
  end

  # Renders the failure itself (callers check `performed?`) so the user gets
  # an immediate error instead of a silently failed job. Returns the
  # recipient count on success.
  def validate_for_dispatch!
    preview = EmailCampaigns::BulkSendService.new(campaign: @campaign)
    begin
      # Touch validate path without claiming — reuses the same checks.
      raise "An email inbox with SMTP enabled is required" unless @campaign.inbox&.channel_type == "Channel::Email" && @campaign.inbox.channel&.smtp_enabled?
      raise "At least one recipient is required" if preview.recipients.empty?
      if preview.recipients.size > EmailCampaigns::BulkSendService::MAX_RECIPIENTS
        raise "Recipient count exceeds limit of #{EmailCampaigns::BulkSendService::MAX_RECIPIENTS}"
      end
    rescue StandardError => e
      render json: { success: false, error: { message: e.message } }, status: :unprocessable_entity
      return nil
    end

    preview.recipients.size
  end

  def parse_scheduled_at(value)
    return nil if value.blank?

    Time.zone.parse(value.to_s)
  rescue ArgumentError, TypeError
    nil
  end

  def apply_inbox_defaults!(campaign)
    return if campaign.inbox_id.blank?

    inbox = Inbox.where(company_scope).find_by(id: campaign.inbox_id)
    return unless inbox&.channel_type == "Channel::Email"

    channel = inbox.channel
    campaign.from_email = campaign.from_email.presence || channel.email
    campaign.from_name = campaign.from_name.presence || inbox.business_name.presence || inbox.name
    campaign.reply_to = campaign.reply_to.presence || channel.email
  end

  def serialize(campaign)
    campaign.as_json.merge(
      "inbox_name" => campaign.inbox&.name,
      "pending_count" => [campaign.total_recipients - campaign.sent_count - campaign.failed_count, 0].max,
    )
  end

  def serialize_email_inbox(inbox)
    channel = inbox.channel
    return nil unless channel

    {
      "id" => inbox.id,
      "name" => inbox.name,
      "email" => channel.email,
      "smtp_enabled" => channel.smtp_enabled?,
      # No SES/DKIM domain verify flow in this build — treat configured
      # email channel inboxes as verified for broadcasting by default.
      "verified" => true,
      "verified_for_sending" => true,
      "business_name" => inbox.business_name,
    }
  end
end
