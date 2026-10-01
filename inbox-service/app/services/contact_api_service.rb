# frozen_string_literal: true

# Real contact-api integration (fixes the gap flagged directly against
# the running code, not guessed: inbound webhooks were storing the raw
# provider address -- a phone number, a Telegram chat id, whatever the
# provider sent -- as `contact_uuid`, without ever calling contact-api
# at all. See InboundMessageBuilder's header comment for where this
# plugs in and Api::WebhooksController's phone-keyed call sites for who
# calls it.
#
# Routed through default-api, NOT contact-api directly -- client-requested
# architecture: default-api sits as middleware between inbox-api and
# contact-api (see internalRoute.ts's `proxyToContactApi`). Same
# PrivateCallAuth hop every other inbox-api->default-api internal call
# already uses. Reduces contact-api's network exposure to "reachable from
# default-api" only -- inbox-api no longer needs direct reachability to
# contact-api's port at all.
#
# Auth, two separate hops:
#   inbox-api -> default-api: `Authorization: Bearer PRIVATE_CALL_SECRET`
#     (#connection below), the same shared secret every other
#     inbox-api->default-api internal call already uses (see
#     captain_ai_reply_job.rb, broadcast_billing_service.rb). Checked by
#     default-api's PrivateCallAuth middleware.
#   default-api -> contact-api: default-api's own ContactApiService.ts
#     builds contact-api's ContactAuth headers itself, from the
#     company_uuid/db_name/user_uuid/user_name/site_uuid this file sends
#     in the request BODY (#auth_body_fields) -- PrivateCallAuth has no
#     JWT to pull that context from the way the public /api/contact/*
#     routes' `auth` middleware does, so it travels explicitly instead.
#     contact-api's ContactAuth check itself is unchanged (still just a
#     required-headers-present check, not cryptographic) -- this doesn't
#     make that check stronger, it just means contact-api only has to
#     trust default-api's network now, not inbox-api's too.
#
# **Real, checked-against-the-source constraint that USED to gate this
# whole service to phone-keyed channels only -- fixed below, not still
# true:** every phone-CREATING endpoint that existed before contact-api
# grew a `/contact/find-or-create` route required a phone number.
# `contact/upsert`'s Joi schema (src/schemas/Contact.ts,
# `createContactValidation`) has `contact.phone` as `required()`;
# `contact/sync` and `contact/add/ai` are the same. That's still true of
# those three endpoints -- #find_or_create_by_phone! below still goes
# through `contact/info`/`contact/upsert` exactly as before, unchanged.
#
# What changed: contact-api now also exposes `POST
# /contact/find-or-create` (ContactController#findOrCreate /
# ContactRepository#findOrCreate, contact-api's own schemas/Contact.ts
# `findOrCreateContactValidation`) -- genuinely idempotent, and able to
# find-or-create from an email address or an opaque per-provider id
# (Facebook PSID, Instagram IGSID, Telegram chat id, a Web Widget
# visitor id) with no phone number involved at all. See
# #find_or_create_by_identifier! below, and
# InboundMessageBuilder#resolve_contact_uuid for where `identifier_type:`
# routes each inbound channel to whichever of the two methods fits.
# Every inbound channel now resolves through one of these two, not just
# the phone-keyed ones (WhatsApp Meta + Infobip, RCS Infobip, SMS
# Bandwidth, Twilio SMS) that could before this.
#
# `contact/info` (read-only phone lookup) is tried before `contact/
# upsert` (create) rather than calling upsert every time, because
# upsert's own semantics are "create, or 422 if this phone already
# exists" (ContactRepository#upsert) -- it is not itself idempotent.
# `find-or-create` doesn't have that problem (see
# #find_or_create_by_identifier!'s own comment), so it skips the
# separate lookup step entirely.
class ContactApiService
  class ContactApiError < StandardError; end

  DEFAULT_LAST_NAME = "Contact"

  class << self
    # Returns contact-api's real contact id (a string -- its Mongo
    # `_id`) for `phone`, scoped to `company_uuid`/`db_name` (both
    # hard-required by contact-api's own ContactAuth), creating a new
    # contact-api record if none exists yet. Raises ContactApiError on
    # any failure -- network, contact-api down, unexpected response
    # shape -- so callers can decide whether to fall back rather than
    # this silently returning something wrong.
    def find_or_create_by_phone!(phone:, company_uuid:, db_name:, user_uuid: nil, user_name: nil, site_uuid: nil, display_name: nil)
      raise ContactApiError, "phone is required" if phone.blank?
      raise ContactApiError, "company_uuid is required" if company_uuid.blank?
      raise ContactApiError, "db_name is required" if db_name.blank?

      auth = { company_uuid: company_uuid, db_name: db_name, user_uuid: user_uuid, user_name: user_name, site_uuid: site_uuid }
      normalized_phone = normalize_phone(phone)
      raise ContactApiError, "phone is invalid" if normalized_phone.blank?

      # PRODUCTION FIX ("Unknown Contact" on RCS/WhatsApp/SMS): this used to
      # be contact/info -> contact/upsert. contact-api's upsert answers
      # `{ data: { message, data: <contact> } }` (ContactRepository#upsert
      # returns `{ message, data: contact }`), so #extract_id never found an
      # `_id`, raised "returned no contact id", and InboundMessageBuilder
      # fell back to the raw phone as contact_uuid -- the contact was
      # created in contact-api but never linked, so the frontend's
      # /contact/detail lookup (needs a Mongo ObjectId) always missed.
      # contact/find-or-create is idempotent (no lookup/422 race) and
      # returns `{ data: { result: <contact> } }`. Name mirrors
      # Floatchat-web-app's Rcs/Infobip WebhookProcessor: the phone itself
      # (`contact_attributes: { name: phone, phone_number: phone }`).
      body = { phone: normalized_phone, name: display_name.presence || normalized_phone }

      response = internal_post("/api/internal/contact/find-or-create") do |req|
        req.body = auth_body_fields(**auth).merge(body)
      end

      if response.success?
        result = response_result(response)
        id = extract_id(result)
        remember_resolved_name(id, result)
        return id if id.present?

        raise ContactApiError, "contact/find-or-create (phone) returned no contact id"
      end

      # Last-resort legacy path (e.g. an older contact-api without
      # find-or-create phone support): lookup, then upsert.
      Rails.logger.warn("[ContactApiService] find-or-create by phone failed (#{response.status}): #{error_message(response).presence || response.body} -- trying contact/info + contact/upsert")
      existing = lookup_by_phone(phone: normalized_phone, **auth)
      return existing if existing.present?

      create_by_phone!(phone: normalized_phone, display_name: display_name.presence || normalized_phone, **auth)
    rescue Faraday::Error => e
      raise ContactApiError, "contact/find-or-create (phone) request failed: #{e.message}"
    end

    # "+<digits>" -- contact-api's Joi pattern is /^[0-9+\-()\s]{10,15}$/
    # and it stores E.164, so hand it exactly that.
    def normalize_phone(raw)
      digits = raw.to_s.gsub(/\D/, "")
      return nil if digits.length < 7 || digits.length > 15

      "+#{digits}"
    end

    # The display name contact-api holds for the contact it just returned
    # (e.g. the generated "Brave Tiger" name of an anonymous website
    # visitor). Cached locally in ContactInbox#display_name so the
    # conversation list shows a real name without depending on the
    # frontend's per-contact /contact/detail lookup.
    def last_resolved_name(id)
      memo = Thread.current[:contact_api_last_resolved]
      memo && memo[:id] == id.to_s ? memo[:name] : nil
    end

    def remember_resolved_name(id, result)
      return if id.blank? || !result.is_a?(Hash)

      name = result["name"]
      name = [name["first"], name["last"]].compact.join(" ").strip if name.is_a?(Hash)
      name = name.to_s.strip.presence
      name ||= result.dig("contact", "phone").presence || result.dig("contact", "email").presence
      Thread.current[:contact_api_last_resolved] = { id: id.to_s, name: name }
    end

    # True when `value` is a real contact-api id (a 24-hex Mongo ObjectId)
    # rather than a fallback raw identifier (a phone, PSID, visitor uuid)
    # left behind when contact-api resolution failed.
    def contact_api_id?(value)
      value.to_s.match?(/\A\h{24}\z/)
    end

    # Companion to #find_or_create_by_phone! for every identifier that
    # isn't a phone number -- an email address, or an opaque
    # per-provider id (Facebook PSID, Instagram IGSID, Telegram chat
    # id, a Web Widget visitor id). Backed by contact-api's `POST
    # /contact/find-or-create` (ContactRepository#findOrCreate) --
    # unlike the phone flow's lookup-then-upsert dance, that endpoint
    # is genuinely idempotent (find-or-create in one call, per its own
    # header comment), so there's no separate lookup step or
    # 422-duplicate retry needed here.
    #
    # `display_name`, when blank, is NOT defaulted to anything here --
    # contact-api itself generates a Chatwoot-parity random name
    # (Haikunator-style, via its own randomContactName.ts helper) for a
    # contact created with no name, the same fallback Chatwoot's real
    # ContactInboxWithContactBuilder#create_contact applies to every
    # channel, not just Web Widget (see that file's own header
    # comment).
    def find_or_create_by_identifier!(company_uuid:, db_name:, external_id: nil, external_id_type: nil, email: nil,
                                       user_uuid: nil, user_name: nil, site_uuid: nil, display_name: nil, social: nil,
                                       contact_uuid: nil)
      raise ContactApiError, "company_uuid is required" if company_uuid.blank?
      raise ContactApiError, "db_name is required" if db_name.blank?
      raise ContactApiError, "external_id or email is required" if external_id.blank? && email.blank? && contact_uuid.blank?

      auth = { company_uuid: company_uuid, db_name: db_name, user_uuid: user_uuid, user_name: user_name, site_uuid: site_uuid }
      body = { name: display_name.presence, email: email, external_id: external_id, external_id_type: external_id_type&.to_s }.compact
      social_payload = normalize_social(social)
      body[:social] = social_payload if social_payload.present?
      # Known contact-api id -> contact-api looks this up first, so an
      # existing contact is enriched in place (never duplicated).
      body[:contact_uuid] = contact_uuid.to_s if contact_api_id?(contact_uuid)

      response = internal_post("/api/internal/contact/find-or-create") do |req|
        req.body = auth_body_fields(**auth).merge(body)
      end

      # An older contact-api (deployed before `social` was added to its
      # findOrCreateContactValidation) rejects the unknown key with a
      # 422 -- retry once without it so contact creation never breaks
      # just because social handles couldn't be saved.
      if response.status == 422 && (body.key?(:social) || body.key?(:contact_uuid)) && (external_id.present? || email.present?)
        Rails.logger.warn("[ContactApiService] find-or-create rejected `social`/`contact_uuid` (#{error_message(response)}) -- retrying without them")
        body.delete(:social)
        body.delete(:contact_uuid)
        response = internal_post("/api/internal/contact/find-or-create") do |req|
          req.body = auth_body_fields(**auth).merge(body)
        end
      end

      if response.success?
        result = response_result(response)
        id = extract_id(result)
        remember_resolved_name(id, result)
        return id if id.present?

        raise ContactApiError, "contact/find-or-create returned no contact id"
      end

      raise ContactApiError, "contact/find-or-create failed (#{response.status}): #{error_message(response).presence || response.body}"
    rescue Faraday::Error => e
      raise ContactApiError, "contact/find-or-create request failed: #{e.message}"
    end

    # Paginates contact-api POST /contact/list for a group and returns
    # unique phone strings. Fetches both CONTACT and LEAD members.
    def phones_for_group(group_id:, company_uuid:, db_name:, user_uuid: nil, user_name: nil, site_uuid: nil)
      recipients_for_group(
        group_id: group_id,
        company_uuid: company_uuid,
        db_name: db_name,
        user_uuid: user_uuid,
        user_name: user_name,
        site_uuid: site_uuid
      ).map { |r| r[:phone] }
    end

    # Same pagination as #phones_for_group, but keeps name fields so SMS
    # broadcasts can render {{first_name}} / {{last_name}} per recipient.
    # Returns Array<Hash> with indifferent keys: phone, first_name, last_name,
    # company_name. Deduped by phone (first win).
    def recipients_for_group(group_id:, company_uuid:, db_name:, user_uuid: nil, user_name: nil, site_uuid: nil)
      raise ContactApiError, "group_id is required" if group_id.blank?
      raise ContactApiError, "company_uuid is required" if company_uuid.blank?
      raise ContactApiError, "db_name is required" if db_name.blank?

      auth = { company_uuid: company_uuid, db_name: db_name, user_uuid: user_uuid, user_name: user_name, site_uuid: site_uuid }
      by_phone = {}
      [false, true].each do |is_lead|
        page = 1
        loop do
          rows, total_pages = list_group_page(group_id: group_id, page: page, is_lead_list: is_lead, **auth)
          rows.each do |row|
            profile = extract_recipient_profile(row)
            next if profile[:phone].blank?
            next if by_phone.key?(profile[:phone])

            by_phone[profile[:phone]] = profile
          end
          break if page >= total_pages || rows.empty?

          page += 1
        end
      end
      by_phone.values
    end

    private

    SOCIAL_KEYS = %w[twitter facebook linkedin whatsapp instagram telegram].freeze

    # Keeps only contact-api's known `social` keys with non-blank string
    # values (see contact-api's ContactModel.ts contactSocialSchema).
    def normalize_social(social)
      return {} unless social.respond_to?(:to_h)

      social.to_h.each_with_object({}) do |(key, value), acc|
        key = key.to_s
        value = value.to_s.strip
        acc[key] = value if SOCIAL_KEYS.include?(key) && value.present?
      end
    end

    def list_group_page(group_id:, page:, is_lead_list:, **auth)
      response = internal_post("/api/internal/contact/list") do |req|
        req.body = auth_body_fields(**auth).merge(
          groupId: group_id.to_s,
          page: page,
          limit: 200,
          isLeadList: is_lead_list
        )
      end

      unless response.success?
        raise ContactApiError, "contact/list failed (#{response.status}): #{error_message(response).presence || response.body}"
      end

      result = response_result(response)
      rows = if result.is_a?(Hash)
               result["rows"] || result["data"] || []
             elsif result.is_a?(Array)
               result
             else
               []
             end
      total_pages = if result.is_a?(Hash)
                      (result["totalPages"] || result["total_pages"] || 1).to_i
                    else
                      1
                    end
      [Array(rows), [total_pages, 1].max]
    rescue Faraday::Error => e
      raise ContactApiError, "contact/list request failed: #{e.message}"
    end

    def extract_phone(row)
      extract_recipient_profile(row)[:phone]
    end

    def extract_recipient_profile(row)
      return blank_profile unless row.is_a?(Hash)

      contact = row["contact"].is_a?(Hash) ? row["contact"] : {}
      name = row["name"].is_a?(Hash) ? row["name"] : {}

      phone = (
        contact["phone"] || row["phone"] || row["contactNumber"] || row["contact_number"]
      ).to_s.strip.gsub(/\s+/, "").presence

      first = name["first"].presence || row["firstName"].presence || row["first_name"].presence
      last = name["last"].presence || row["lastName"].presence || row["last_name"].presence
      company = (
        row["companyName"] || row["company_name"] || contact["company"] ||
        row.dig("profile", "company")
      ).presence

      {
        phone: phone,
        first_name: first.to_s,
        last_name: last.to_s,
        company_name: company.to_s
      }
    end

    def blank_profile
      { phone: nil, first_name: "", last_name: "", company_name: "" }
    end

    def lookup_by_phone(phone:, **auth)
      response = internal_post("/api/internal/contact/info") do |req|
        req.body = auth_body_fields(**auth).merge(phone: phone)
      end
      return nil unless response.success?

      extract_id(response_result(response))
    rescue Faraday::Error => e
      raise ContactApiError, "contact/info request failed: #{e.message}"
    end

    def create_by_phone!(phone:, display_name:, **auth)
      first, last = split_display_name(display_name)

      response = internal_post("/api/internal/contact/upsert") do |req|
        req.body = auth_body_fields(**auth).merge(name: { first: first, last: last }, contact: { phone: phone })
      end

      if response.success?
        result = response_result(response)
        id = extract_id(result)
        remember_resolved_name(id, result)
        return id if id.present?

        raise ContactApiError, "contact/upsert returned no contact id"
      end

      # Race: another request created a contact for this phone between
      # our lookup and this create. contact-api answers that with a
      # 422 "Phone already exists." (ContactRepository#upsert's own
      # duplicate check) -- re-run the lookup once instead of surfacing
      # a spurious failure for what is actually a successful outcome.
      # (default-api's proxy forwards contact-api's status/message
      # through unchanged -- see internalRoute.ts's proxyToContactApi --
      # so this still sees a real 422 here, not a generic 500.)
      message = error_message(response)
      if response.status == 422 && message.to_s.match?(/phone already exists/i)
        found = lookup_by_phone(phone: phone, **auth)
        return found if found.present?
      end

      raise ContactApiError, "contact/upsert failed (#{response.status}): #{message.presence || response.body}"
    rescue Faraday::Error => e
      raise ContactApiError, "contact/upsert request failed: #{e.message}"
    end

    # contact-api's real response envelope, confirmed live against a real
    # /contact/find-or-create call: { success, data: { message, data: {
    # ...the actual record... } } } -- one level deeper than this used to
    # unwrap. Not a shape this file invented an assumption about in
    # isolation: default-api's own ContactController#upsert already reads
    # the exact same shape (`apiResponse.data.data.data ||
    # apiResponse.data.data.data.result`, where `apiResponse.data` is this
    # method's `response.body`) -- this was just written against a
    # shallower assumption that real contact-api responses never actually
    # matched, so #find_or_create_by_identifier! raised "returned no
    # contact id" despite contact-api succeeding with a real _id. Not
    # caused by routing through default-api -- default-api forwards
    # contact-api's body verbatim (see internalRoute.ts's
    # proxyToContactApi), so a direct call would have hit the same bug;
    # it just was never exercised against a real response until now.
    def response_result(response)
      return nil unless response.body.is_a?(Hash)

      inner = response.body.dig("data", "data")
      return inner["result"] || inner if inner.is_a?(Hash)

      response.body.dig("data", "result") || response.body["data"] || response.body["result"]
    end

    def error_message(response)
      return nil unless response.body.is_a?(Hash)

      response.body.dig("error", "message") || response.body["message"]
    end

    def extract_id(result)
      return nil unless result.is_a?(Hash)

      id = result["_id"] || result["id"]
      id = id["$oid"] if id.is_a?(Hash)
      id.to_s.presence
    end

    # contact-api requires both name.first and name.last, non-blank
    # (Contact.ts's createContactValidation) -- there's rarely a real
    # name for a phone-only inbound sender at first contact. Mirrors
    # what Chatwoot itself does for phone-only contacts: fall back to
    # the phone number itself as the display name rather than sending
    # a blank one contact-api would reject outright.
    def split_display_name(display_name)
      name = display_name.presence || "Contact"
      parts = name.strip.split(/\s+/, 2)
      first = parts[0].presence || name
      last = parts[1].presence || DEFAULT_LAST_NAME
      [first, last]
    end

    # Tenant/auth context, merged into the request BODY (not sent as
    # headers any more -- see this file's own header comment for why:
    # default-api's PrivateCallAuth route has no JWT to pull it from).
    # ContactAuth on contact-api's own side still only hard-requires the
    # first two (company_uuid/db_name) to be non-blank -- default-api's
    # proxy route enforces that same minimum before it ever calls
    # contact-api (see internalRoute.ts's proxyToContactApi) -- so a
    # missing user_uuid/user_name/site_uuid (the common case for an
    # inbound provider webhook -- there's no acting human user) falls
    # back to a clearly-synthetic value rather than sending a blank
    # field ContactAuth would 401 on further downstream.
    def auth_body_fields(company_uuid:, db_name:, user_uuid: nil, user_name: nil, site_uuid: nil)
      {
        company_uuid: company_uuid,
        db_name: db_name,
        user_uuid: user_uuid.presence || "inbox-api-webhook",
        user_name: user_name.presence || "inbox-api",
        site_uuid: site_uuid,
      }.compact
    end

    # Points at default-api now, not contact-api directly (see this
    # file's header comment). CONTACT_API_URL is an optional override --
    # falls back to AUTHENTICATION_API_URL, which every prod box already
    # has configured (it's default-api's address, used for token
    # verification) so this works with zero new config on a box that
    # already has auth working, same fallback broadcast_billing_service.rb
    # already uses for the same reason.
    # PRODUCTION FIX (no contacts created for ANY channel, incl. website):
    # these /api/internal/contact/* routes live on default-api only. Prod's
    # CONTACT_API_URL was set per .env.example to contact-api itself
    # (:3007), which has no such route -- and contact-api's
    # InternalServerCall middleware 403s any request whose Host isn't
    # localhost/private-IP, which is exactly what a call from inside the
    # inbox-api Docker container (host.docker.internal) looks like. Every
    # call failed, and every inbound sender fell back to a local-only id.
    #
    # Now: default-api first (DEFAULT_API_URL, else AUTHENTICATION_API_URL
    # -- already proven reachable, it's what every login goes through),
    # CONTACT_API_URL only as a last resort. A 404/403/405 or a connection
    # error moves on to the next candidate instead of failing outright.
    RETRYABLE_STATUSES = [403, 404, 405, 502, 503].freeze

    def base_urls
      [ENV["DEFAULT_API_URL"], ENV["AUTHENTICATION_API_URL"], ENV["CONTACT_API_URL"]]
        .map { |u| u.to_s.strip.chomp("/") }.reject(&:blank?).uniq
    end

    def internal_post(path, &block)
      urls = base_urls
      raise ContactApiError, "DEFAULT_API_URL/AUTHENTICATION_API_URL is not configured" if urls.empty?

      last_response = nil
      last_error = nil
      urls.each do |url|
        begin
          response = connection(url).post(path, &block)
        rescue Faraday::Error => e
          Rails.logger.warn("[ContactApiService] POST #{url}#{path} failed: #{e.class}: #{e.message}")
          last_error = e
          next
        end

        if RETRYABLE_STATUSES.include?(response.status)
          Rails.logger.warn("[ContactApiService] POST #{url}#{path} -> #{response.status} #{response.body.to_s[0, 200]} -- trying next base URL")
          last_response = response
          next
        end

        if response.status == 401
          Rails.logger.error("[ContactApiService] POST #{url}#{path} -> 401: PRIVATE_CALL_SECRET differs between inbox-api and default-api")
        end
        return response
      end

      return last_response if last_response

      raise last_error
    end

    def connection(base_url)
      secret = ENV["PRIVATE_CALL_SECRET"].presence
      raise ContactApiError, "PRIVATE_CALL_SECRET is not configured" if secret.blank?

      Faraday.new(url: base_url) do |f|
        f.request :json
        f.response :json, content_type: /\bjson/
        f.headers["Authorization"] = "Bearer #{secret}"
        f.options.timeout = 10
        f.options.open_timeout = 5
        f.adapter Faraday.default_adapter
      end
    end
  end
end
