module Api
  module Broadcasting
    # SMS broadcast campaigns — create / list / stats / recipients / schedule
    # lifecycle. `#send_campaign` queues ::Broadcasting::Sms::CampaignSendService (no billing)
    # which dispatches via smpp-gateway POST /send/batch. Scheduled campaigns
    # are fired by ::Broadcasting::Sms::ScheduleCampaignJob + the minute DispatchDueCampaignsJob sweep.
    class SmsCampaignsController < Api::Broadcasting::BaseController
      before_action :set_sms_campaign, only: %i[
        show update destroy send_campaign cancel pause resume recipients
      ]

      def index
        campaigns = ::Broadcasting::SmsCampaign.where(company_scope).delivery_list
        campaigns = apply_search(campaigns)
        campaigns = apply_date_range(campaigns)

        total = campaigns.count
        take = [(params[:take] || 20).to_i, 100].min
        skip = [params[:skip].to_i, 0].max
        page = campaigns.offset(skip).limit(take)

        render_success(
          { "data" => page.map(&:as_api_json), "total" => total }
        )
      end

      def stats
        scope = ::Broadcasting::SmsCampaign.where(company_scope).delivery_list
        scope = apply_date_range(scope)

        submitted = scope.sum(:total_recipients)
        delivered = scope.sum(:delivered_count)
        failed = scope.sum(:failed_count)
        sent = scope.sum(:sent_count)
        pending = [submitted - sent - delivered - failed, 0].max

        # Must pass a Hash as the positional `data` arg — bare `"k" => v`
        # pairs are treated as kwargs by Ruby 3 and blow up render_success.
        render_success(
          {
            "submitted" => submitted,
            "delivered" => delivered,
            "failed" => failed,
            "sent" => sent,
            "pending" => pending
          }
        )
      end

      def show
        render_success @sms_campaign.as_api_json
      end

      def create
        campaign = ::Broadcasting::SmsCampaign.new(
          sms_campaign_params.merge(
            company_uuid: Current.company_uuid,
            created_by_user_uuid: Current.user_uuid,
            company_db_name: Current.db_name
          )
        )
        apply_create_status!(campaign)
        campaign.total_recipients = count_recipients(campaign)
        campaign.save!
        EventPublisher.sms_campaign_updated(campaign)

        if campaign.status == "queued"
          ::Broadcasting::Sms::CampaignSendService.new(campaign: campaign).call
          campaign.reload
        elsif campaign.status == "scheduled"
          ::Broadcasting::Sms::ScheduleCampaignJob.enqueue(campaign)
        end

        render_success campaign.as_api_json, status: :created
      end

      def update
        unless ::Broadcasting::SmsCampaign::EDITABLE_STATUSES.include?(@sms_campaign.status)
          return render json: { success: false, error: { message: "Only scheduled or paused campaigns can be edited" } },
                        status: :unprocessable_entity
        end

        @sms_campaign.update!(sms_campaign_update_params)
        @sms_campaign.update!(total_recipients: count_recipients(@sms_campaign))
        EventPublisher.sms_campaign_updated(@sms_campaign)
        ::Broadcasting::Sms::ScheduleCampaignJob.enqueue(@sms_campaign) if @sms_campaign.status == "scheduled"
        render_success @sms_campaign.as_api_json
      end

      def destroy
        @sms_campaign.destroy!
        head :no_content
      end

      def send_campaign
        unless %w[draft queued failed].include?(@sms_campaign.status)
          return render json: { success: false, error: { message: "Campaign is not in a sendable state" } },
                        status: :unprocessable_entity
        end

        if @sms_campaign.scheduled_at.present? && @sms_campaign.scheduled_at > Time.current
          @sms_campaign.update!(status: "scheduled")
          EventPublisher.sms_campaign_updated(@sms_campaign)
          ::Broadcasting::Sms::ScheduleCampaignJob.enqueue(@sms_campaign)
          return render_success({ "message" => "Campaign scheduled", "campaign" => @sms_campaign.as_api_json })
        end

        @sms_campaign.update!(status: "queued", total_recipients: count_recipients(@sms_campaign))
        result = ::Broadcasting::Sms::CampaignSendService.new(campaign: @sms_campaign).call
        unless result[:success]
          return render json: { success: false, error: { message: result[:error] } },
                        status: :unprocessable_entity
        end

        render_success({ "message" => "Campaign queued for sending", "campaign" => @sms_campaign.reload.as_api_json })
      end

      def cancel
        @sms_campaign.update!(status: "cancelled", cancelled_at: Time.current)
        EventPublisher.sms_campaign_updated(@sms_campaign)
        render_success @sms_campaign.as_api_json
      end

      def pause
        unless @sms_campaign.status == "scheduled"
          return render json: { success: false, error: { message: "Only scheduled campaigns can be paused" } },
                        status: :unprocessable_entity
        end

        @sms_campaign.update!(status: "paused")
        EventPublisher.sms_campaign_updated(@sms_campaign)
        render_success @sms_campaign.as_api_json
      end

      def resume
        unless @sms_campaign.status == "paused"
          return render json: { success: false, error: { message: "Only paused campaigns can be resumed" } },
                        status: :unprocessable_entity
        end

        @sms_campaign.update!(status: "scheduled")
        EventPublisher.sms_campaign_updated(@sms_campaign)
        ::Broadcasting::Sms::ScheduleCampaignJob.enqueue(@sms_campaign)
        render_success @sms_campaign.as_api_json
      end

      def recipients
        page = [(params[:page] || 1).to_i, 1].max
        per_page = [(params[:per_page] || 25).to_i, 100].min
        scope = @sms_campaign.sms_recipients.order(id: :asc)
        total_count = scope.count
        rows = scope.offset((page - 1) * per_page).limit(per_page)

        render_success(
          {
            "data" => rows.map(&:as_api_json),
            "meta" => {
              "current_page" => page,
              "total_pages" => [(total_count.to_f / per_page).ceil, 1].max,
              "total_count" => total_count,
              "per_page" => per_page
            }
          }
        )
      end

      private

      def set_sms_campaign
        @sms_campaign = ::Broadcasting::SmsCampaign.where(company_scope).find(params[:id])
      end

      def sms_campaign_params
        params.require(:sms_campaign).permit(
          :name, :campaign_type, :body, :route_type, :encoding, :sms_parts,
          :sms_sender_id_id, :sms_template_id, :contact_group_id, :recipients_raw,
          :filter_duplicates, :scheduled_at, :repeat_pattern, :repeat_timezone
        )
      end

      def sms_campaign_update_params
        params.require(:sms_campaign).permit(
          :body, :scheduled_at, :repeat_pattern, :repeat_timezone, :name,
          :contact_group_id, :recipients_raw
        )
      end

      def apply_create_status!(campaign)
        if campaign.scheduled_at.present? && campaign.scheduled_at > Time.current
          campaign.status = "scheduled"
        else
          campaign.status = "queued"
        end
      end

      def count_recipients(campaign)
        ::Broadcasting::Sms::CampaignSendService.new(campaign: campaign).recipient_phones.size
      rescue StandardError => e
        Rails.logger.warn("[SmsCampaignsController] count_recipients fallback: #{e.message}")
        raw = campaign.recipients_raw.to_s.strip
        return 0 if raw.blank? && campaign.contact_group_id.blank?

        if raw.start_with?("[")
          rows = JSON.parse(raw)
          return rows.is_a?(Array) ? rows.size : 0
        end

        raw.split(/[\n,;]+/).map(&:strip).reject(&:blank?).uniq.size
      rescue JSON::ParserError
        0
      end

      def apply_search(scope)
        q = params[:q].to_s.strip
        return scope if q.blank?

        scope.where("name ILIKE :q OR body ILIKE :q", q: "%#{q}%")
      end

      def apply_date_range(scope)
        case params[:range].to_s
        when "today"
          scope.where(created_at: Time.current.beginning_of_day..Time.current.end_of_day)
        when "yesterday"
          day = 1.day.ago
          scope.where(created_at: day.beginning_of_day..day.end_of_day)
        when "last_7_days"
          scope.where(created_at: 7.days.ago.beginning_of_day..)
        when "last_30_days"
          scope.where(created_at: 30.days.ago.beginning_of_day..)
        when "custom"
          from = parse_date(params[:from])
          to = parse_date(params[:to])
          return scope if from.blank? && to.blank?

          scope = scope.where("created_at >= ?", from.beginning_of_day) if from
          scope = scope.where("created_at <= ?", to.end_of_day) if to
          scope
        else
          scope
        end
      end

      def parse_date(value)
        return if value.blank?

        Date.parse(value.to_s)
      rescue ArgumentError
        nil
      end
    end
  end
end
