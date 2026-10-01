# frozen_string_literal: true

# Chatwoot-parity contact-name enrichment for Facebook Messenger /
# Instagram DMs -- ported from Floatchat-web-app's
# Messages::Facebook::MessageBuilder#contact_params /
# #process_contact_params_result (the reference this repo is meant to
# match, per the contact-handling gap-fix this file is part of).
# Chatwoot uses the `koala` gem's Koala::Facebook::API#get_object; this
# build has no Koala dependency (see Gemfile), so this is a small
# direct Graph API call via Faraday instead -- the same HTTP client
# every other Graph API service in this repo already uses
# (FacebookMessengerService, WhatsappCloudApiService,
# MetaEmbeddedSignupService, Broadcasting::Whatsapp::TemplateSyncService all share this
# exact connection pattern and GRAPH_API_BASE version pin).
#
# Best-effort only, by design: any failure (network, an expired/
# uninstalled page token, "no profile available for this user" -- the
# reference app's own Koala::Facebook::ClientError 2018218 case for an
# echo/system sender) returns nil rather than raising, so a contact
# always still gets created -- ContactApiService's find_or_create_by_
# identifier! call just gets no `display_name`, and contact-api's own
# random-name fallback (randomContactName.ts) picks up from there, the
# same way Chatwoot itself falls back to "John Doe" rather than failing
# the whole inbound message over a profile lookup.
class FacebookProfileService
  GRAPH_API_BASE = "https://graph.facebook.com/v22.0".freeze

  class << self
    # `platform:` — :facebook (Channel::FacebookPage's PSID, whose
    # Graph API profile splits first_name/last_name) or :instagram
    # (Channel::Instagram's IGSID, whose Graph API profile only offers
    # a single combined `name` field — there is no first/last split on
    # Instagram's side, same as the reference app's own
    # process_contact_params_result only ever being fed Facebook-shaped
    # results).
    def fetch_display_name(platform:, psid_or_igsid:, access_token:)
      return nil if psid_or_igsid.blank? || access_token.blank?

      fields = platform == :instagram ? "name" : "first_name,last_name"
      response = connection.get("/#{psid_or_igsid}") do |req|
        req.params["fields"] = fields
        req.params["access_token"] = access_token
      end
      return nil unless response.success? && response.body.is_a?(Hash)

      extract_name(platform, response.body)
    rescue Faraday::Error => e
      Rails.logger.warn("[FacebookProfileService] profile lookup failed for #{psid_or_igsid}: #{e.message}")
      nil
    end

    private

    def extract_name(platform, body)
      if platform == :instagram
        body["name"].presence
      else
        "#{body['first_name']} #{body['last_name']}".strip.presence
      end
    end

    def connection
      Faraday.new(url: GRAPH_API_BASE) do |f|
        f.request :json
        f.response :json, content_type: /\bjson$/
        f.adapter Faraday.default_adapter
      end
    end
  end
end
