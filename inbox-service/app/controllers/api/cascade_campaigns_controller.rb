# Cascade Broadcasting — campaign CRUD + lifecycle actions. Ported from
# Floatchat-web-app's
# app/controllers/api/v1/accounts/broadcasting/cascade_campaigns_controller.rb.
# `Current.account` -> `company_scope`; `render json:` -> `render_success`/
# manual limit+offset, matching Api::RcsCampaignsController's own
# established convention. Billing (`cost_preview`, `Billing::UsageGuard`
# guards) is dropped -- no wallet subsystem in this build; `recipient_preview`
# takes cost_preview's place so the builder UI still has a number to show
# before Start.
class Api::CascadeCampaignsController < Api::BaseController
  before_action :set_cascade_campaign, only: %i[show update destroy start cancel pause resume recipients recipient_preview]

  def index
    # Reconciliation only ever matters for campaigns still marked running,
    # regardless of which page the caller is looking at.
    Broadcasting::CascadeCampaign.where(company_scope).where(status: "running").find_each { |c| reconcile_if_finished!(c) }

    scope = Broadcasting::CascadeCampaign.where(company_scope).includes(:contact_group, :stacks).order(created_at: :desc)
    scope = scope.where(status: status_filter_values) if params[:status].present?
    total = scope.count
    take = params.fetch(:take, 20).to_i
    skip = params.fetch(:skip, 0).to_i
    campaigns = scope.limit(take).offset(skip)

    render_success campaigns_with_progress(campaigns), meta: { total: total, status_counts: status_counts_by_tab }
  end

  def show
    reconcile_if_finished!(@cascade_campaign)
    render_success @cascade_campaign.as_json(include: { stacks: {}, recipients: {} })
  end

  def create
    campaign = Broadcasting::CascadeCampaign.new(cascade_campaign_params.merge(company_uuid: Current.company_uuid, created_by_user_uuid: Current.user_uuid))
    stacks_data = params.dig(:cascade_campaign, :stacks) || []

    ActiveRecord::Base.transaction do
      campaign.save!
      stacks_data.each do |s|
        campaign.stacks.create!(
          position: s[:position],
          channel: s[:channel],
          config: s[:config] || {},
          fallback_on_statuses: s[:fallback_on_statuses].presence || ["failed", "timed_out", "error"],
          timeout_minutes: (s[:timeout_minutes].to_i.positive? ? s[:timeout_minutes].to_i : 15)
        )
      end
    end

    EventPublisher.broadcasting_campaign_updated(campaign, channel: "cascade")
    render_success campaign.as_json(include: :stacks), status: :created
  end

  def update
    attrs = cascade_campaign_params

    if params.dig(:cascade_campaign, :status) == "draft"
      unless %w[draft scheduled paused].include?(@cascade_campaign.status)
        return render json: { success: false, error: { message: "Campaign cannot be reverted to draft in its current state" } }, status: :unprocessable_entity
      end

      attrs = attrs.merge(status: "draft")
    end

    # The builder re-saves the whole draft (including its stacks) every
    # time you move from the Stacks step to Review -- only the FIRST such
    # save is a #create (which already replaces stacks wholesale); every
    # save after that hits this action, so without handling :stacks here
    # too, any stack you add/remove/reorder on a second pass through the
    # builder silently never reaches the database. Once a campaign has
    # actually started, its stacks can no longer be swapped out from under
    # it -- CascadeRecipient#current_stack_position and
    # CascadeAttempt#stack_id reference specific stack rows by position,
    # so replacing them mid-flight would corrupt the fallback logic (see
    # ExecutionService#evaluate_attempt).
    stacks_data = params.dig(:cascade_campaign, :stacks)
    if stacks_data && !%w[draft scheduled paused].include?(@cascade_campaign.status)
      return render json: { success: false, error: { message: "Stacks cannot be changed once the campaign has started" } }, status: :unprocessable_entity
    end

    ActiveRecord::Base.transaction do
      @cascade_campaign.update!(attrs)
      if stacks_data
        @cascade_campaign.stacks.destroy_all
        stacks_data.each do |s|
          @cascade_campaign.stacks.create!(
            position: s[:position],
            channel: s[:channel],
            config: s[:config] || {},
            fallback_on_statuses: s[:fallback_on_statuses].presence || ["failed", "timed_out", "error"],
            timeout_minutes: (s[:timeout_minutes].to_i.positive? ? s[:timeout_minutes].to_i : 15)
          )
        end
      end
    end

    render_success @cascade_campaign.as_json(include: :stacks)
  end

  def destroy
    @cascade_campaign.destroy!
    head :no_content
  end

  def recipient_preview
    render_success Broadcasting::Cascade::ExecutionService.new(campaign: @cascade_campaign).recipient_preview
  end

  def start
    unless %w[draft scheduled].include?(@cascade_campaign.status)
      return render json: { success: false, error: { message: "Campaign cannot be started in its current state" } }, status: :unprocessable_entity
    end

    # force_start: the campaign list's "Start" action promises to start
    # sending right now, full stop -- it always sets this. Without it, a
    # draft saved with a future scheduled_at would silently re-defer here
    # instead of sending. The builder's own "Schedule send"/"Send now"
    # button omits this flag on purpose, so editing/re-confirming an
    # already-scheduled campaign doesn't accidentally fire it immediately.
    force_start = ActiveModel::Type::Boolean.new.cast(params[:force_start])
    defer_to_schedule = !force_start && @cascade_campaign.scheduled_at.present? && @cascade_campaign.scheduled_at > Time.current

    if defer_to_schedule
      @cascade_campaign.update!(status: "scheduled")
      EventPublisher.broadcasting_campaign_updated(@cascade_campaign, channel: "cascade")
      render_success({ message: "Campaign scheduled" })
    else
      Broadcasting::CascadeBroadcastLaunchJob.perform_later(@cascade_campaign.id)
      render_success({ message: "Campaign started" })
    end
  end

  # 'paused' stays cancellable -- the Scheduled tab's list only ever shows
  # campaigns with status scheduled/paused, so Cancel there always targets
  # one of those two.
  def cancel
    if %w[running scheduled paused].include?(@cascade_campaign.status)
      ActiveRecord::Base.transaction do
        @cascade_campaign.update!(status: "cancelled", cancelled_at: Time.current)
        cancel_in_flight_recipients!
      end
      EventPublisher.broadcasting_campaign_updated(@cascade_campaign, channel: "cascade")
      render_success({ message: "Campaign cancelled" })
    else
      render json: { success: false, error: { message: "Cannot cancel in current state" } }, status: :unprocessable_entity
    end
  end

  def pause
    if @cascade_campaign.status_scheduled?
      @cascade_campaign.update!(status: "paused")
      EventPublisher.broadcasting_campaign_updated(@cascade_campaign, channel: "cascade")
      render_success({ message: "Campaign paused", campaign: @cascade_campaign })
    else
      render json: { success: false, error: { message: "Only scheduled campaigns can be paused" } }, status: :unprocessable_entity
    end
  end

  def resume
    unless @cascade_campaign.status_paused?
      return render json: { success: false, error: { message: "Only paused campaigns can be resumed" } }, status: :unprocessable_entity
    end

    if @cascade_campaign.scheduled_at.blank?
      @cascade_campaign.update!(status: "draft")
      Broadcasting::CascadeBroadcastLaunchJob.perform_later(@cascade_campaign.id)
      render_success({ message: "Campaign resumed" })
    elsif @cascade_campaign.scheduled_at <= Time.current
      render json: { success: false, error: { message: "This broadcast's scheduled time has already passed. Edit the schedule before resuming." } },
             status: :unprocessable_entity
    else
      @cascade_campaign.update!(status: "scheduled")
      EventPublisher.broadcasting_campaign_updated(@cascade_campaign, channel: "cascade")
      render_success({ message: "Campaign resumed", campaign: @cascade_campaign })
    end
  end

  def recipients
    scope = @cascade_campaign.recipients.order(created_at: :desc)
    total = scope.count
    take = params.fetch(:take, 25).to_i
    skip = params.fetch(:skip, 0).to_i
    render_success scope.limit(take).offset(skip).as_json, meta: { total: total }
  end

  private

  def set_cascade_campaign
    @cascade_campaign = Broadcasting::CascadeCampaign.where(company_scope).find(params[:id])
  end

  # Mirrors the "Scheduled" tab treating a paused campaign as still
  # belonging under "Scheduled" -- there is no separate "Paused" tab.
  def status_filter_values
    return %w[scheduled paused] if params[:status] == "scheduled"

    params[:status]
  end

  def status_counts_by_tab
    counts = Broadcasting::CascadeCampaign.where(company_scope).group(:status).count
    paused = counts.delete("paused").to_i
    counts["scheduled"] = counts.fetch("scheduled", 0) + paused
    counts
  end

  # The list view shows how far a campaign's cascade has actually run -- the
  # furthest stack position any recipient has been dispatched on -- rather
  # than a delivered/total recipient count. One grouped query for the whole
  # page instead of one MAX per row.
  def campaigns_with_progress(campaigns)
    campaign_ids = campaigns.map(&:id)

    furthest_by_campaign = Broadcasting::CascadeRecipient
                            .where(campaign_id: campaign_ids)
                            .group(:campaign_id)
                            .maximum(:current_stack_position)

    # A step only counts as failed here if it never delivered for any
    # recipient -- one delivery on a step proves it works.
    attempt_rows = Broadcasting::CascadeAttempt
                    .where(campaign_id: campaign_ids, status: %w[delivered failed timed_out error])
                    .pluck(:campaign_id, :stack_id, :status)

    failed_steps_by_campaign = attempt_rows
                                .group_by { |campaign_id, _stack_id, _status| campaign_id }
                                .transform_values do |campaign_rows|
                                  campaign_rows
                                    .group_by { |_campaign_id, stack_id, _status| stack_id }
                                    .count { |_stack_id, stack_rows| stack_rows.none? { |row| row.last == "delivered" } }
                                end

    campaigns.map do |campaign|
      campaign
        .as_json(include: { stacks: {}, contact_group: { only: %i[id name] } })
        .merge(
          "furthest_stack_position" => furthest_by_campaign[campaign.id] || 0,
          "failed_step_count" => failed_steps_by_campaign[campaign.id] || 0
        )
    end
  end

  def reconcile_if_finished!(campaign)
    return unless campaign.status_running?

    Broadcasting::Cascade::ExecutionService.new(campaign: campaign).check_campaign_completion(campaign)
  end

  def cancel_in_flight_recipients!
    in_flight = @cascade_campaign.recipients.where(status: %w[queued in_progress])
    count = in_flight.count
    return unless count.positive?

    in_flight.update_all(status: "cancelled", finished_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
    @cascade_campaign.increment!(:recipients_cancelled, count)
    @cascade_campaign.decrement!(:recipients_in_progress, count)
  end

  def cascade_campaign_params
    params.require(:cascade_campaign).permit(:name, :contact_group_id, :recipients_raw, :scheduled_at)
  end
end
