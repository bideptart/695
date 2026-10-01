# RCS/Cascade Broadcasting scheduled/recurring dispatch. In production this
# runs automatically every minute via Broadcasting::DispatchDueCampaignsJob
# (a self-rescheduling Sidekiq job kicked off at server startup -- see
# config/initializers/sidekiq.rb and that job's own header comment for why:
# no sidekiq-cron/sidekiq-scheduler gem, and nothing in this app's deploy
# tooling provides an external cron). This task exists for manual/ad-hoc
# invocation (e.g. `bin/rails broadcasting:dispatch_scheduled` from a shell)
# and calls the exact same service the job does.
namespace :broadcasting do
  desc "Dispatch RCS/Cascade campaigns whose scheduled_at has come due, and generate each RCS campaign's next recurring occurrence"
  task dispatch_scheduled: :environment do
    Broadcasting::ScheduledDispatchService.new.call
  end
end
