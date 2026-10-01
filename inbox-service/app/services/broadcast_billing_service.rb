# The campaign wallet bridge — inbox-api holds no money, default-api's
# `companies.credits` is the wallet, so charge and refund go over
# default-api's internal (PrivateCallAuth) API. Plays the role
# Billing::BroadcastBatchChargeService / BroadcastBatchRefundService play
# in Floatchat-web-app, reduced to what one campaign needs: one upfront
# charge, one bundled refund.
#
# Fail-open by design when unconfigured: a dev box without
# BILLING_API_URL/PRIVATE_CALL_SECRET sends campaigns free rather than
# blocking the pipeline — same posture as cost_per_message defaulting to 0.
# Fail-CLOSED on an actual declined charge (insufficient credits raises).
class BroadcastBillingService
  class InsufficientBalanceError < StandardError; end

  def initialize(company_uuid:)
    @company_uuid = company_uuid
  end

  def configured?
    base_url.present? && secret.present?
  end

  # Charge `amount` upfront. Raises InsufficientBalanceError when
  # default-api declines; returns true when charged (or billing is not
  # configured and the charge is skipped).
  def charge!(amount, reference:)
    return true if amount.to_d <= 0 || !configured?

    response = connection.post("/api/internal/broadcast-billing/charge") do |req|
      req.body = { company_uuid: @company_uuid, amount: amount.to_f, reference: reference }
    end
    return true if response.success?

    message = response.body.is_a?(Hash) ? response.body.dig("error", "message") : nil
    raise InsufficientBalanceError, message || "Wallet charge was declined"
  end

  # Refund part of an earlier charge. Never raises — a refund that fails
  # must not flip an already-settled campaign; it logs for reconciliation.
  def refund(amount, reference:)
    return if amount.to_d <= 0 || !configured?

    response = connection.post("/api/internal/broadcast-billing/refund") do |req|
      req.body = { company_uuid: @company_uuid, amount: amount.to_f, reference: reference }
    end
    Rails.logger.error("[BroadcastBillingService] refund failed for #{reference}: HTTP #{response.status}") unless response.success?
  rescue StandardError => e
    Rails.logger.error("[BroadcastBillingService] refund errored for #{reference}: #{e.message}")
  end

  private

  def base_url
    ENV["BILLING_API_URL"].presence || ENV["AUTHENTICATION_API_URL"].presence
  end

  def secret
    ENV["PRIVATE_CALL_SECRET"].presence
  end

  def connection
    Faraday.new(url: base_url) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.headers["Authorization"] = "Bearer #{secret}"
      f.adapter Faraday.default_adapter
    end
  end
end
