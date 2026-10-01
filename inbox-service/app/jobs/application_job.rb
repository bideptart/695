# Standard ActiveJob base -- this app never had an app/jobs directory at
# all until background jobs were actually needed (see this file's
# sibling jobs' header comments). No retry_on/discard_on defaults set
# here; each job declares its own, since inbound webhook processing
# (best-effort, already has its own per-event `safely` rescue) and
# outbound channel sends (should retry transient provider errors) want
# different policies -- see MessageDeliveryJob vs. the Webhooks::*Job
# classes.
class ApplicationJob < ActiveJob::Base
end
