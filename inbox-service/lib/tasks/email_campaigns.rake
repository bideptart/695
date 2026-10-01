# Safety net / manual kick for scheduled email broadcasts. The live path
# is EmailCampaigns::ScheduledDispatchPoller inside the Sidekiq process
# (plus the wait_until fast-path on send/reschedule). This rake task is
# for ops when Sidekiq was down, Redis was flushed, or you want to force
# a sweep without waiting for the next poll tick — same shape as
# lib/tasks/sla.rake / broadcasting.rake:
#
#   */5 * * * * cd /path/to/inbox-api && bin/rails email_campaigns:dispatch_scheduled
#
namespace :email_campaigns do
  desc "Enqueue launch jobs for scheduled email campaigns whose scheduled_at has passed"
  task dispatch_scheduled: :environment do
    EmailCampaigns::ScheduledDispatchService.new.call
  end
end
