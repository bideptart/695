# WhatsApp broadcast campaigns — port of Floatchat-web-app's
# Api::V1::Accounts::Broadcasting::WhatsappCampaignsController.
# Lives under Api::Broadcasting; URLs are /api/broadcasting/whatsapp-campaigns
# via routes `namespace :broadcasting`. Models/jobs/services under Broadcasting::.
class Api::Broadcasting::WhatsappCampaignsController < Api::BaseController
  before_action :set_campaign, only: %i[show update destroy send_campaign cancel pause resume recipients]

  def index
    scope = Broadcasting::WhatsappCampaign.where(company_scope)
    scope = scope.where("name ILIKE :q OR body_text ILIKE :q", q: "%#{params[:q]}%") if params[:q].present?
    scope = scope.where(status: params[:status]) if params[:status].present?

    total = scope.count
    campaigns = scope.order(created_at: :desc)
                     .limit(params.fetch(:take, 20).to_i)
                     .offset(params.fetch(:skip, 0).to_i)
    render_success(campaigns.map { |c| serialize(c) }, meta: { total: total })
  end

  def stats
    scope = Broadcasting::WhatsappCampaign.where(company_scope)
    meta_approved = Broadcasting::WhatsappMessageTemplate.where(company_scope).where("LOWER(status) = 'approved'").count
    twilio_approved = Broadcasting::TwilioWhatsappTemplate.where(company_scope).where("LOWER(status) = 'approved'").count
    render_success(
      {
        campaigns: scope.count,
        active: scope.where(status: %w[queued preparing sending scheduled]).count,
        messages_sent: scope.sum(:sent_count),
        messages_failed: scope.sum(:failed_count),
        connected_numbers: Channel::Whatsapp.where(company_scope).count +
          Channel::TwilioSms.where(company_scope).whatsapp.count,
        approved_templates: meta_approved + twilio_approved,
      },
    )
  end

  # Compose "From" select — Meta Cloud + Twilio WhatsApp numbers.
  def channels
    meta = Channel::Whatsapp.where(company_scope).order(:phone_number).map do |c|
      {
        "id" => c.id,
        "provider" => "meta",
        "channel_whatsapp_id" => c.id,
        "phone_number" => c.phone_number,
        "display_phone_number" => c.phone_number,
      }
    end

    twilio = Channel::TwilioSms.where(company_scope).whatsapp.order(:phone_number).map do |c|
      number = c.phone_number.presence || c.messaging_service_sid
      {
        "id" => c.id,
        "provider" => "twilio",
        "channel_twilio_sms_id" => c.id,
        "phone_number" => number,
        "display_phone_number" => number,
      }
    end

    render_success(meta + twilio)
  end

  # Approved templates for the selected From number (Meta or Twilio).
  def templates
    provider = params[:provider].to_s
    if provider == "twilio" || params[:channel_twilio_sms_id].present?
      scope = Broadcasting::TwilioWhatsappTemplate.where(company_scope).where("LOWER(status) = 'approved'")
      scope = scope.where(channel_twilio_sms_id: params[:channel_twilio_sms_id]) if params[:channel_twilio_sms_id].present?
      return render_success(
        scope.order(:name).map do |t|
          t.as_json(only: %i[id name language category components status channel_twilio_sms_id])
           .merge("provider" => "twilio")
        end,
      )
    end

    scope = Broadcasting::WhatsappMessageTemplate.where(company_scope).where("LOWER(status) = 'approved'")
    scope = scope.where(channel_whatsapp_id: params[:channel_whatsapp_id]) if params[:channel_whatsapp_id].present?
    render_success(
      scope.order(:name).map do |t|
        t.as_json(only: %i[id name language category components status channel_whatsapp_id])
         .merge("provider" => "meta")
      end,
    )
  end

  def show
    render_success serialize(@campaign)
  end

  def create
    campaign = Broadcasting::WhatsappCampaign.new(
      campaign_params.merge(
        company_uuid: Current.company_uuid,
        created_by_user_uuid: Current.user_uuid,
        manual_numbers: normalized_numbers,
      ),
    )
    campaign.total_recipients = campaign.manual_numbers.size
    campaign.save!
    render_success serialize(campaign), status: :created
  end

  def update
    unless @campaign.status_draft? || @campaign.status_scheduled? || @campaign.status_paused?
      return render_error("Only draft, scheduled or paused campaigns can be edited", :unprocessable_entity)
    end

    attrs = campaign_params
    attrs = attrs.merge(manual_numbers: normalized_numbers) if params.dig(:whatsapp_campaign, :manual_numbers).present?
    @campaign.update!(attrs)
    @campaign.update!(total_recipients: @campaign.manual_numbers.size)
    render_success serialize(@campaign)
  end

  def destroy
    return render_error("Cancel the campaign before deleting it", :unprocessable_entity) if @campaign.in_flight?

    @campaign.destroy
    head :no_content
  end

  def send_campaign
    return render_error("Campaign is not in a sendable state", :unprocessable_entity) unless @campaign.sendable?

    # "Send now" on an already-scheduled/paused campaign must actually send
    # now — clear the stale scheduled_at first, otherwise the future-check
    # below just re-schedules it for the same later time and this endpoint
    # silently no-ops from the clicker's point of view. Not present in the
    # reference app (its Schedule page only offers pause/resume/cancel; this
    # button is this build's own addition on top of it), so it needs its
    # own fix rather than a straight port.
    send_immediately = ActiveModel::Type::Boolean.new.cast(params[:send_immediately])
    @campaign.scheduled_at = nil if send_immediately

    if @campaign.scheduled_at.present? && @campaign.scheduled_at > Time.current
      @campaign.update!(status: "scheduled")
      Broadcasting::WhatsappBroadcastLaunchJob.set(wait_until: @campaign.scheduled_at).perform_later(@campaign.id)
      render_success(serialize(@campaign), meta: { message: "Campaign scheduled" })
    else
      @campaign.update!(status: "queued", scheduled_at: nil)
      Broadcasting::WhatsappBroadcastLaunchJob.perform_later(@campaign.id)
      render_success(serialize(@campaign), meta: { message: "Campaign queued" })
    end
  end

  def cancel
    return render_error("Cannot cancel in current state", :unprocessable_entity) unless @campaign.cancellable?

    was_in_flight = %w[preparing sending].include?(@campaign.status)
    @campaign.update!(status: "cancelled", cancelled_at: Time.current)
    # In-flight cancels settle now (mark unsent failed + bundled refund);
    # recipient jobs racing this are fine — settlement's claim is one-time.
    Broadcasting::Whatsapp::SettlementService.new(campaign: @campaign).call if was_in_flight
    render_success serialize(@campaign.reload)
  end

  def pause
    return render_error("Only scheduled campaigns can be paused", :unprocessable_entity) unless @campaign.status_scheduled?

    @campaign.update!(status: "paused")
    render_success serialize(@campaign)
  end

  def resume
    return render_error("Only paused campaigns can be resumed", :unprocessable_entity) unless @campaign.status_paused?

    if @campaign.scheduled_at.present? && @campaign.scheduled_at <= Time.current
      return render_error("This broadcast's scheduled time has already passed. Edit the schedule before resuming.", :unprocessable_entity)
    end

    @campaign.update!(status: "scheduled")
    Broadcasting::WhatsappBroadcastLaunchJob.set(wait_until: @campaign.scheduled_at).perform_later(@campaign.id)
    render_success serialize(@campaign)
  end

  def recipients
    scope = @campaign.recipients.order(:id)
    scope = scope.where(status: params[:status]) if params[:status].present?
    total = scope.count
    rows = scope.limit(params.fetch(:take, 50).to_i).offset(params.fetch(:skip, 0).to_i)
    render_success(rows.as_json, meta: { total: total })
  end

  private

  def set_campaign
    @campaign = Broadcasting::WhatsappCampaign.where(company_scope).find(params[:id])
  end

  def campaign_params
    params.require(:whatsapp_campaign).permit(
      :name, :kind, :channel_whatsapp_id, :channel_twilio_sms_id,
      :whatsapp_message_template_id, :twilio_whatsapp_template_id,
      :body_text, :scheduled_at, :cost_per_message,
      template_variables: {}, manual_numbers: []
    )
  end

  # Accepts an array or a newline/comma-separated string; normalises to
  # digits-only E.164-ish, dedupes, drops junk — same rules as the
  # bulk-send service so what the user sees is what will send.
  def normalized_numbers
    raw = params.dig(:whatsapp_campaign, :manual_numbers)
    list = raw.is_a?(Array) ? raw : raw.to_s.split(/[\n,;]+/)
    list.filter_map { |n| Broadcasting::Whatsapp::BulkSendService.normalize_number(n) }.uniq
  end

  def serialize(campaign)
    template_name = if campaign.twilio?
                      campaign.twilio_whatsapp_template&.name
                    else
                      campaign.whatsapp_message_template&.name
                    end
    channel_phone = if campaign.twilio?
                      campaign.channel_twilio_sms&.phone_number.presence ||
                        campaign.channel_twilio_sms&.messaging_service_sid
                    else
                      campaign.channel_whatsapp&.phone_number
                    end

    campaign.as_json.merge(
      "provider" => campaign.twilio? ? "twilio" : "meta",
      "template_name" => template_name,
      "channel_phone_number" => channel_phone,
    )
  end

  def render_error(message, status)
    render json: { success: false, error: { message: message } }, status: status
  end
end
