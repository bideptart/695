module Api
  module Broadcasting
    # Cross-cutting list of SMS campaigns that haven't gone out yet
    # (scheduled + paused). Pause / resume / cancel live on SmsCampaignsController
    # member routes; this controller is the Scheduled screen's index + show.
    class SmsScheduledCampaignsController < Api::Broadcasting::BaseController
      def index
        campaigns = ::Broadcasting::SmsCampaign.where(company_scope).scheduled_queue
        render_success(campaigns.map(&:as_scheduled_json))
      end

      def show
        campaign = ::Broadcasting::SmsCampaign.where(company_scope).find(params[:id])
        render_success campaign.as_scheduled_json
      end
    end
  end
end
