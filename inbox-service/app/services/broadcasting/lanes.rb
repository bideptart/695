# frozen_string_literal: true

require "zlib"

module Broadcasting
  # Maps a company to one of a fixed pool of Sidekiq queues ("lanes") so one
  # company's broadcast campaign can't starve another's. Deterministic by
  # company_uuid (not round-robin) -- the same company always lands in the
  # same lane, which is what makes per-company ordering/fairness
  # meaningful. These lanes are polled exclusively by the dedicated
  # broadcast-worker process (config/sidekiq_broadcasting.yml,
  # docker-compose.yml's `sidekiq_broadcasting` service) at its own,
  # higher concurrency -- NOT by the main worker's config/sidekiq.yml --
  # so a large SMS send gets real parallelism instead of sharing 5 threads
  # with deliveries/webhooks/default.
  #
  # Ported from the reference Floatchat-web-app's Broadcasting::Lanes
  # (app/services/broadcasting/lanes.rb there), adapted for company_uuid --
  # a UUID string here, not an auto-increment account id there -- via a
  # stable CRC32 hash. Ruby's String#hash is randomized per process by
  # default (hash seed changes on every boot), which would put the same
  # company in a different lane after every restart; CRC32 is stable.
  module Lanes
    COUNT = 16

    def self.queue_for(company_uuid)
      "broadcasting_#{Zlib.crc32(company_uuid.to_s) % COUNT}"
    end
  end
end
