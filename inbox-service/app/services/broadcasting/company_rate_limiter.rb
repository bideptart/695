# frozen_string_literal: true

module Broadcasting
  # Per-company, per-channel send-rate cap, enforced at the moment of
  # submit/send rather than at enqueue time -- queueing is unbounded,
  # sending is what the limit governs.
  #
  # Fixed-window counter: one Redis key per (company, channel, wall-clock
  # second), INCRBY'd per attempted send, expiring after 2s. Coarser than a
  # true token bucket but accurate at 1-second granularity, which is what a
  # TPS limit means anyway.
  #
  # Channel is a first-class part of the key (see RedisAlfred's
  # broadcast_tps_window format) -- SMS, RCS, WhatsApp and Email each get
  # their own independent budget for the same company. That matters for two
  # different reasons depending on the channel: SMPP is a carrier window we
  # can push close to (this app owns the pacing, see DEFAULT_SMS_BROADCAST_TPS
  # above 1000 for the SMPP TPS work), whereas RCS (Infobip HTTP API) and
  # WhatsApp (Meta Cloud API / Twilio) enforce their own server-side rate
  # limits -- WhatsApp specifically ties throughput to the sending number's
  # quality/tier rating, so sending too fast risks the provider throttling
  # or restricting the number, not just a dropped message. The limits here
  # are deliberately conservative defaults for those two, meant as a safety
  # ceiling more than a throughput target; Email's default is a generic SMTP
  # send-rate guess since actual provider caps vary widely (Cloud API/
  # Gmail/M365/self-hosted).
  #
  # Ported from the reference Floatchat-web-app's
  # Broadcasting::AccountRateLimiter (app/services/broadcasting/
  # account_rate_limiter.rb there) -- renamed for this app's company_uuid
  # tenancy model, and extended with the channel dimension the reference
  # doesn't need (it only ever rate-limits SMS). One real gap versus the
  # reference: there is no Account/Company ActiveRecord model in inbox-api
  # to hang a per-tenant `broadcast_tps` setting off of (checked -- no such
  # table in db/schema.rb), so limit_for always returns each channel's
  # DEFAULT_TPS today. See its comment below for where a real per-company
  # override plugs in once that setting exists somewhere reachable from
  # here (tenant-api, most likely).
  class CompanyRateLimiter
    # One env var per channel, same ENV.fetch pattern as the original
    # DEFAULT_SMS_BROADCAST_TPS -- each independently tunable in
    # .env/docker-compose without a code change. RCS/WhatsApp defaults are
    # intentionally conservative (see class comment); SMS keeps its
    # existing 100 default (overridden to 1000 in this app's real .env for
    # the SMPP TPS work). Email's is a generic starting point for
    # self-hosted/SMTP-relay sending.
    DEFAULT_TPS = {
      sms: ENV.fetch("DEFAULT_SMS_BROADCAST_TPS", "100").to_i,
      rcs: ENV.fetch("DEFAULT_RCS_BROADCAST_TPS", "20").to_i,
      whatsapp: ENV.fetch("DEFAULT_WHATSAPP_BROADCAST_TPS", "15").to_i,
      email: ENV.fetch("DEFAULT_EMAIL_BROADCAST_TPS", "30").to_i,
    }.freeze

    class << self
      # Reserves up to `count` slots in this second's window for one
      # company+channel in a single round trip (INCRBY), instead of the
      # caller acquiring one slot at a time in a loop --
      # Broadcasting::Sms::BroadcastSendJob processes up to
      # SmppGatewaySendService::BATCH_SIZE (1,000) recipients per job, and a
      # plain per-recipient incr there would mean up to ~2,000 sequential
      # Redis round trips (incr + conditional expire) inside a single
      # Sidekiq thread before a single message was sent.
      #
      # Returns how many of the requested `count` fall within budget -- the
      # caller treats that many recipients (in whatever order it passed
      # them) as acquired and the rest as deferred.
      def acquire_batch(company_uuid, channel, limit, count)
        return 0 unless count.positive?

        key = RedisAlfred.key_for(:broadcast_tps_window, company_uuid: company_uuid, channel: channel, epoch_second: Time.now.to_i)
        new_total = RedisAlfred.incrby(key, count)
        old_total = new_total - count
        RedisAlfred.expire(key, 2) if old_total.zero?

        [limit - old_total, 0].max.clamp(0, count)
      end

      # Convenience for the one-job-per-recipient channels (RCS, WhatsApp,
      # Email) -- those jobs check a single slot at send time rather than
      # claiming a whole batch up front the way Broadcasting::Sms::
      # BroadcastSendJob does. Equivalent to
      # `acquire_batch(company_uuid, channel, limit_for(company_uuid, channel), 1) == 1`.
      def allow?(company_uuid, channel)
        acquire_batch(company_uuid, channel, limit_for(company_uuid, channel), 1) == 1
      end

      # No per-company override exists yet (see class comment) -- always
      # this channel's DEFAULT_TPS for now. Kept as its own method, not
      # inlined at call sites, so wiring a real per-company setting later is
      # a one-place change.
      def limit_for(_company_uuid, channel)
        DEFAULT_TPS.fetch(channel.to_sym)
      end
    end
  end
end
