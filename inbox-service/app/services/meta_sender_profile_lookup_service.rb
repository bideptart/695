# Fetches a Messenger/Instagram sender's real display name from Meta's
# Graph API -- what real Chatwoot does on first contact (Facebook::
# IncomingMessageService / Instagram::IncomingMessageService both resolve
# the sender's profile before creating a Contact) and what this build was
# skipping: MessengerWebhookProcessing#process_messenger_event! used to
# call find_or_create_conversation! with no display_name at all, so every
# Facebook/Instagram contact landed with nothing for the frontend to show
# but its "Unknown Contact" fallback (see ContactInbox#display_name /
# InboundMessageBuilder's header comment for where this plugs in --
# contact-api itself can't create a contact from an opaque PSID/IGSID, so
# this is stored locally instead, not sent to contact-api).
#
# Only ever called once per NEW contact_inbox (see the caller in
# MessengerWebhookProcessing) -- a Graph API round-trip on every inbound
# message would be wasteful and unnecessary once the name is cached.
# Failures here (invalid/expired token, Graph API down, rate limited)
# never block message ingestion: same fallback-safe philosophy as
# ContactApiService -- log and return nil, letting the caller fall back
# to the raw PSID/IGSID exactly like before this existed.
#
# instagram-channel-build-plan.md, Phase 1 (Gap 2) -- this used to be
# hardcoded to graph.facebook.com with Messenger's first_name/last_name/
# name fields for BOTH channels. That's wrong for Instagram: Meta's
# current Instagram Messaging surface ("Instagram API with Instagram
# Login") only documents its User Profile lookup under the
# graph.instagram.com host, with a different field set (name/username/
# profile_pic/...), and a Facebook-shaped request against that host with
# an Instagram-scoped token was just failing every time -- silently, since
# any failure here already falls back to a generic placeholder name (see
# below), so this was never surfaced as an error, just as an Instagram
# contact that never once got a real name. GRAPH_API_HOSTS/PROFILE_FIELDS
# below key off the calling channel's class so each channel hits its own
# correct host/fields; Facebook's behavior is completely unchanged.
class MetaSenderProfileLookupService
  GRAPH_API_HOSTS = {
    "Channel::FacebookPage" => "https://graph.facebook.com/v22.0",
    # Same v22.0 pin the rest of this codebase's Graph API callers use
    # (FacebookMessengerService, InstagramMessengerService) -- Meta's own
    # docs show v25.0 as current as of this writing, but bumping the
    # pinned version everywhere is a separate, deliberate decision, not
    # something to slip in via this fix.
    "Channel::Instagram" => "https://graph.instagram.com/v22.0",
  }.freeze

  PROFILE_FIELDS = {
    "Channel::FacebookPage" => "first_name,last_name,name",
    # Instagram's User Profile API has no first_name/last_name -- name/
    # username/profile_pic (among others) per Meta's messaging-api/
    # user-profile reference; only the two actually used by #build_name
    # are requested here.
    "Channel::Instagram" => "name,username",
  }.freeze

  # @param sender_id [String] the contact's page-scoped id -- PSID
  #   (Messenger) or IGSID (Instagram DMs).
  # @param access_token [String] the owning Channel's own Graph API token
  #   -- Channel::FacebookPage#page_access_token or
  #   Channel::Instagram#access_token; both call this the same way.
  # @param channel_class [Class] Channel::FacebookPage or Channel::Instagram
  #   -- picks the Graph API host/fields above.
  # @return [String, nil] "First Last" for Facebook (or whatever
  #   combination of first_name/last_name/name Meta actually returns),
  #   "name" or "username" for Instagram, or nil on any failure/blank
  #   response.
  def self.fetch_display_name(sender_id:, access_token:, channel_class:)
    fetch_profile(sender_id: sender_id, access_token: access_token, channel_class: channel_class)&.dig(:name)
  end

  # Same lookup as #fetch_display_name, but returns both the display
  # name and (Instagram only) the @username, so the caller can also save
  # the username as the contact's social handle -- what
  # Floatchat-web-app does with `social_profiles: { instagram: username }`
  # (Instagram::WebhooksBaseService#build_instagram_attributes).
  # @return [Hash, nil] `{ name:, username: }` or nil on any failure.
  def self.fetch_profile(sender_id:, access_token:, channel_class:)
    return nil if sender_id.blank? || access_token.blank?

    response = connection(channel_class).get("/#{sender_id}") do |req|
      req.params["fields"] = PROFILE_FIELDS.fetch(channel_class.name, PROFILE_FIELDS["Channel::FacebookPage"])
      req.params["access_token"] = access_token
    end

    unless response.success? && response.body.is_a?(Hash)
      # Confirmed against live traffic (for Facebook -- see git history):
      # Meta's Messenger Platform User Profile API routinely 400s here
      # (code 100, e.g. subcode 33 "Unsupported get request... does not
      # exist, cannot be loaded due to missing permissions") unless the
      # Page has the pages_messaging permission in Advanced Access and
      # the PSID is fresh enough for Meta to still resolve it. Real
      # Chatwoot's own Messages::Facebook::MessageBuilder#contact_params
      # hits this exact failure in production and treats it as an
      # ordinary, expected outcome (log, fall back to a generic name)
      # rather than something to alert on -- same here, for both
      # channels. See MessengerWebhookProcessing#messenger_sender_display_name
      # for the fallback name this nil return leads to.
      error = response.body.is_a?(Hash) ? response.body.dig("error", "message") : response.body
      Rails.logger.info("[MetaSenderProfileLookupService] Graph API profile lookup unavailable for #{sender_id} (#{response.status}): #{error}")
      return nil
    end

    {
      name: build_name(response.body, channel_class),
      username: channel_class.name == "Channel::Instagram" ? response.body["username"].presence : nil,
    }
  rescue Faraday::Error => e
    Rails.logger.warn("[MetaSenderProfileLookupService] Graph API lookup failed for #{sender_id}: #{e.message}")
    nil
  end

  def self.build_name(body, channel_class)
    return body["name"].presence || body["username"].presence if channel_class.name == "Channel::Instagram"

    full = [body["first_name"], body["last_name"]].compact_blank.join(" ")
    full.presence || body["name"].presence
  end
  private_class_method :build_name

  def self.connection(channel_class)
    base_url = GRAPH_API_HOSTS.fetch(channel_class.name, GRAPH_API_HOSTS["Channel::FacebookPage"])
    Faraday.new(url: base_url) do |f|
      f.request :json
      f.response :json, content_type: /\bjson$/
      f.adapter Faraday.default_adapter
    end
  end
  private_class_method :connection
end
