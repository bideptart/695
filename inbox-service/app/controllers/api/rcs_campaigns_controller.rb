# RCS Broadcasting — campaign CRUD, lifecycle actions, and delivery-report
# aggregates. Ported from Floatchat-web-app's
# app/controllers/api/v1/accounts/broadcasting/rcs_campaigns_controller.rb
# (+ its shared broadcasting/base_controller.rb, folded in below since this
# app only has the one broadcast channel so far). `Current.account` ->
# `company_scope`; `render json:` -> `render_success`/manual
# limit+offset, matching this app's own established pagination
# convention (see Api::ConversationsController#index).
class Api::RcsCampaignsController < Api::BaseController
  MAX_DAILY_VOLUME_DAYS = 90

  before_action :set_rcs_campaign, only: %i[show update destroy cancel pause resume recipients]

  def index
    scope = filtered_campaigns
    scope = scope.where("name ILIKE :q OR body_text ILIKE :q", q: "%#{params[:q]}%") if params[:q].present?
    scope = scope.where(status: params[:status]) if params[:status].present?
    total = scope.count
    take = params.fetch(:take, 20).to_i
    skip = params.fetch(:skip, 0).to_i
    campaigns = scope.order(created_at: :desc).limit(take).offset(skip)
    render_success campaigns.as_json, meta: { total: total }
  end

  def stats
    scope = filtered_campaigns
    submitted = scope.sum(:total_count)
    sent = scope.sum(:rcs_sent_count)
    delivered = scope.sum(:delivered_count)
    failed = scope.sum(:failed_count)
    read = scope.sum(:read_count)
    fallback = scope.sum(:fallback_count)
    render_success({
      submitted: submitted, sent: sent, delivered: delivered, failed: failed,
      pending: [submitted - sent - delivered - failed, 0].max,
      read: read, read_rate: rate(read, delivered), sms_fallback: fallback,
    })
  end

  def dashboard
    scope = filtered_campaigns
    campaign_ids = scope.pluck(:id)
    recipients = Broadcasting::RcsRecipient.where(rcs_message_id: campaign_ids)

    render_success({
      daily_volume: daily_volume(campaign_ids, recipients),
      status_distribution: status_distribution(recipients),
      top_inboxes: top_inboxes(scope),
    })
  end

  def show
    render_success @rcs_campaign.as_json
  end

  def create
    p = rcs_campaign_params
    scheduled = p[:scheduled_at].present?
    status = scheduled ? "scheduled" : "queued"
    campaign = Broadcasting::RcsCampaign.new(p.merge(company_uuid: Current.company_uuid, status: status))
    campaign.save!
    Broadcasting::RcsBroadcastLaunchJob.perform_later(campaign.id, Current.user_uuid) unless scheduled
    EventPublisher.broadcasting_campaign_updated(campaign, channel: "rcs")
    render_success campaign.as_json, status: :created
  end

  def update
    @rcs_campaign.update!(rcs_campaign_params)
    render_success @rcs_campaign.as_json
  end

  def destroy
    @rcs_campaign.destroy!
    head :no_content
  end

  # 'paused' stays cancellable -- the Schedule page's list only ever shows
  # campaigns with status scheduled/paused, so Cancel there always targets
  # one of those two.
  def cancel
    if %w[queued sending scheduled paused].include?(@rcs_campaign.status)
      @rcs_campaign.update!(status: "cancelled", cancelled_at: Time.current)
      EventPublisher.broadcasting_campaign_updated(@rcs_campaign, channel: "rcs")
      render_success({ message: "Campaign cancelled" })
    else
      render json: { success: false, error: { message: "Cannot cancel in current state" } }, status: :unprocessable_entity
    end
  end

  def pause
    if @rcs_campaign.status_scheduled?
      @rcs_campaign.update!(status: "paused")
      EventPublisher.broadcasting_campaign_updated(@rcs_campaign, channel: "rcs")
      render_success({ message: "Campaign paused", campaign: @rcs_campaign })
    else
      render json: { success: false, error: { message: "Only scheduled campaigns can be paused" } }, status: :unprocessable_entity
    end
  end

  def resume
    unless @rcs_campaign.status_paused?
      return render json: { success: false, error: { message: "Only paused campaigns can be resumed" } }, status: :unprocessable_entity
    end
    if @rcs_campaign.scheduled_at.present? && @rcs_campaign.scheduled_at <= Time.current
      return render json: { success: false, error: { message: "This broadcast's scheduled time has already passed. Edit the schedule before resuming." } },
                    status: :unprocessable_entity
    end

    @rcs_campaign.update!(status: "scheduled")
    EventPublisher.broadcasting_campaign_updated(@rcs_campaign, channel: "rcs")
    render_success({ message: "Campaign resumed", campaign: @rcs_campaign })
  end

  def recipients
    scope = @rcs_campaign.recipients.order(created_at: :desc)
    total = scope.count
    take = params.fetch(:take, 25).to_i
    skip = params.fetch(:skip, 0).to_i
    render_success scope.limit(take).offset(skip).as_json, meta: { total: total }
  end

  private

  def set_rcs_campaign
    @rcs_campaign = Broadcasting::RcsCampaign.where(company_scope).find(params[:id])
  end

  def filtered_campaigns
    scope_by_date_range(Broadcasting::RcsCampaign.where(company_scope).where.not(status: "draft"))
  end

  def scope_by_date_range(scope)
    case params[:range]
    when "today" then scope.where(created_at: Time.current.all_day)
    when "yesterday" then scope.where(created_at: 1.day.ago.all_day)
    when "last_30_days" then scope.where(created_at: 30.days.ago..)
    when "custom"
      scope = scope.where(created_at: params[:from]..) if params[:from].present?
      scope = scope.where(created_at: ..params[:to]) if params[:to].present?
      scope
    else scope.where(created_at: 7.days.ago..)
    end
  end

  def date_range_bounds
    today = Time.current.to_date
    case params[:range]
    when "today" then [today, today]
    when "yesterday" then [1.day.ago.to_date, 1.day.ago.to_date]
    when "last_30_days" then [30.days.ago.to_date, today]
    when "custom" then custom_date_range_bounds(today)
    else [6.days.ago.to_date, today]
    end
  end

  def custom_date_range_bounds(today)
    from = parse_date(params[:from]) || today - (MAX_DAILY_VOLUME_DAYS - 1).days
    to = parse_date(params[:to]) || today
    from = to if from > to
    from = [from, to - (MAX_DAILY_VOLUME_DAYS - 1).days].max
    [from, to]
  end

  def parse_date(value)
    return nil if value.blank?

    Date.parse(value.to_s)
  rescue ArgumentError
    nil
  end

  def rate(numerator, denominator)
    return 0 if denominator.zero?

    (numerator.to_f / denominator * 100).round(1).clamp(0, 100)
  end

  def daily_volume(campaign_ids, recipients)
    from, to = date_range_bounds
    window = from.beginning_of_day..to.end_of_day
    metrics = {
      sent: group_by_day(recipients.where(sent_at: window), :sent_at),
      delivered: group_by_day(recipients.where(delivered_at: window), :delivered_at),
      read: group_by_day(recipients.where(read_at: window), :read_at),
      failed: group_by_day(recipients.where(failed_at: window), :failed_at),
      sms_fallback: group_by_day(recipients.capability_sms_fallback.where(created_at: window), :created_at),
    }
    (from..to).map { |day| { date: day.to_s }.merge(metrics.transform_values { |h| h[day] || 0 }) }
  end

  def group_by_day(scope, column)
    scope.group("date(#{column})").count
  end

  def status_distribution(recipients)
    {
      sent: recipients.status_sent.count,
      delivered: recipients.status_delivered.count,
      read: recipients.status_read.count,
      failed: recipients.status_failed.count,
    }
  end

  def top_inboxes(scope)
    scope.distinct.pluck(:inbox_id).compact.map do |inbox_id|
      inbox_scope = scope.where(inbox_id: inbox_id)
      sent = inbox_scope.sum(:rcs_sent_count)
      delivered = inbox_scope.sum(:delivered_count)
      {
        inbox_id: inbox_id,
        inbox_name: inbox_name(inbox_id),
        sent: sent,
        delivered: delivered,
        read: inbox_scope.sum(:read_count),
        failed: inbox_scope.sum(:failed_count),
        deliverability: rate(delivered, sent),
      }
    end
  end

  def inbox_name(inbox_id)
    Inbox.where(company_scope).find_by(id: inbox_id)&.name || "Inbox #{inbox_id}"
  end

  def rcs_campaign_params
    permitted = params.require(:rcs_campaign).permit(
      :name, :inbox_id, :message_kind, :body_text, :recipients_raw,
      :sms_fallback_enabled, :contact_group_id, :scheduled_at, :repeat_pattern, :repeat_timezone
    )
    permitted[:rich_card] = params[:rcs_campaign][:rich_card].permit! if params.dig(:rcs_campaign, :rich_card).present?
    permitted[:carousel_cards] = params[:rcs_campaign][:carousel_cards].map(&:permit!) if params.dig(:rcs_campaign, :carousel_cards).present?
    permitted[:suggestions] = params[:rcs_campaign][:suggestions].map(&:permit!) if params.dig(:rcs_campaign, :suggestions).present?
    permitted
  end
end
