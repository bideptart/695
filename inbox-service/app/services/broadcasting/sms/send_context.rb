# frozen_string_literal: true

module Broadcasting
  module Sms
    # Everything Broadcasting::Sms::BroadcastSendJob needs that is the same
    # for every recipient in a campaign, resolved once per job and cached
    # per process -- the sender/DLT/template/gateway lookups (previously
    # redone on every job in #build_context) plus the company's rate limit.
    #
    # Note this app already renders each recipient's body up front, in
    # Broadcasting::Sms::CampaignSendService#create_recipients! at insert
    # time -- unlike the reference app, which renders lazily inside the
    # send worker. That's kept as-is here (it's a reasonable simplification
    # the earlier SMS broadcasting audit already called out); this context
    # object still caches the raw `body` as a fallback for a recipient whose
    # rendered_body somehow came back blank.
    #
    # Ported from the reference Floatchat-web-app's
    # Broadcasting::Sms::SendContext (app/services/broadcasting/sms/
    # send_context.rb there).
    class SendContext
      # Long enough that a campaign's burst of jobs is served almost
      # entirely from cache, short enough that a mid-flight change (a DLT
      # entity approved, a sender header edited) is picked up without a
      # deploy.
      TTL = 60

      # A campaign's send data is immutable once built, so entries are
      # shared freely across Sidekiq threads. Concurrent::Map keeps the read
      # path lock-free; each value is a frozen hash written in a single
      # assignment, so a reader sees either the whole old entry or the whole
      # new one.
      CACHE = Concurrent::Map.new
      # Sidekiq processes are long-lived and campaigns are unbounded, so
      # drop everything once the map grows past a campaign count no real
      # broadcast window reaches. Worst case is a rebuild per campaign, not
      # a leak.
      MAX_ENTRIES = 200

      class << self
        def for(campaign_id)
          entry = CACHE[campaign_id]
          return entry[:data] if entry && Time.current - entry[:cached_at] < TTL

          data = build(campaign_id)
          CACHE.clear if CACHE.size >= MAX_ENTRIES
          CACHE[campaign_id] = { cached_at: Time.current, data: data }.freeze
          data
        end

        private

        def build(campaign_id)
          campaign = Broadcasting::SmsCampaign.find(campaign_id)
          sender = campaign.sms_sender_id
          template = campaign.sms_template
          entity = sender&.dlt_entity

          {
            company_uuid: campaign.company_uuid,
            tps_limit: Broadcasting::CompanyRateLimiter.limit_for(campaign.company_uuid, :sms),
            # DLT sends carry a real per-company approved sender (sms_sender_id).
            # Quick SMS never does -- campaign_type "quick" campaigns are
            # created with sms_sender_id_id: nil on purpose (DLT registration
            # isn't required for them) -- so this is the one place Quick
            # SMS's "From" is actually decided. QUICK_SMS_SENDER_ID is a
            # single platform-wide value (the frontend's Quick SMS composer
            # already promises "shared sender ID configured by your
            # administrator" -- this is that administrator's one dial, not a
            # per-company setting). Falls back to the literal "SMS" if unset
            # so this never blocks a send in dev/before it's configured.
            from: sender&.sender_id.presence || sender&.header.presence || ENV.fetch("QUICK_SMS_SENDER_ID", "TUMMOC"),
            pe_id: entity&.entity_id,
            template_id: template&.dlt_template_id,
            gateway_id: SmppGatewaySendService.new.pick_gateway_id,
            body: campaign.body
          }.freeze
        end
      end
    end
  end
end
