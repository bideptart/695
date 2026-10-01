# Ported near-verbatim from Floatchat-web-app's
# app/services/broadcasting/rcs/content_builder.rb — no logic changes.
# Already field-compatible with this app's own RCS Template suggestion
# shape (Api::RcsTemplatesController / rcs_template.rb: {type, label,
# value, url, phoneNumber, postback, ...} — see #build_suggestions below,
# which reads `label`/`value`/`postback` exactly as this build's template
# builder writes them).
#
# Converts a Broadcasting::RcsCampaign into the `content` hash sent to
# Infobip's RCS Business Messaging API (`POST {base_url}/rcs/2/messages`,
# same endpoint/shape InfobipRcsService already uses for inbox agent
# replies — see Broadcasting::Rcs::BulkSendService/RcsBroadcastWorker for
# how this plugs into that same client).
#
# Infobip RCS API v2 content shapes:
#
#   TEXT:
#     { type: 'TEXT', text: '...', suggestions?: [] }
#
#   CARD:
#     { type: 'CARD',
#       orientation: 'VERTICAL'|'HORIZONTAL',   <- top-level
#       alignment:   'LEFT'|'RIGHT',             <- top-level
#       content: { media?, title, description?, suggestions? },   <- per-card buttons
#       suggestions?: [] }                                        <- top-level chips
#
#   CAROUSEL:
#     { type: 'CAROUSEL',
#       cardWidth: 'SMALL'|'MEDIUM',
#       contents: [
#         { media?, title, description?, suggestions? }  <- FLAT, no orientation/alignment/content wrapper
#       ] }
#
# postbackData fallback chain (Infobip requires non-empty, max 2048 chars):
#   postbackData -> postback -> value (REPLY only) -> button text -> "action_{n}"
module Broadcasting
  module Rcs
    class ContentBuilder
      # `variables:` -- a recipient's {phone, first_name, last_name,
      # company_name, email} profile (Broadcasting::Rcs::BulkSendService#
      # recipient_profiles), rendered into body_text/title/description via
      # Broadcasting::Rcs::VariableRenderer so a broadcast's own {{first_name}}
      # (inserted through the composer's "Add dynamic field" picker, same as
      # Send Email's) actually resolves per recipient instead of going out
      # literally -- see RcsBroadcastJob, which builds one ContentBuilder per
      # recipient rather than once per campaign specifically so this can vary.
      def initialize(campaign, variables: {})
        @campaign = campaign
        @variables = variables
      end

      def call
        case @campaign.message_kind
        when "rich_card" then build_card
        when "carousel" then build_carousel
        else build_text
        end
      end

      private

      def render(text)
        Broadcasting::Rcs::VariableRenderer.render(text, @variables)
      end

      def build_text
        content = { type: "TEXT", text: render(@campaign.body_text) }
        suggestions = build_suggestions(normalise_suggestions(@campaign.suggestions))
        content[:suggestions] = suggestions if suggestions&.any?
        content
      end

      def build_card
        card = normalise_hash(@campaign.rich_card) || {}

        inner = {}
        media = build_media(card)
        inner[:media] = media if media
        inner[:title] = render(card["title"].presence || @campaign.body_text)
        inner[:description] = render(card["description"]) if card["description"].present?
        per_card_suggestions = build_suggestions(normalise_suggestions(card["suggestions"]))
        inner[:suggestions] = per_card_suggestions if per_card_suggestions&.any?

        outer = {
          type: "CARD",
          orientation: (card["orientation"] || "VERTICAL").upcase,
          alignment: (card["alignment"] || "LEFT").upcase,
          content: inner,
        }
        top_suggestions = build_suggestions(normalise_suggestions(@campaign.suggestions))
        outer[:suggestions] = top_suggestions if top_suggestions&.any?
        outer
      end

      def build_carousel
        cards = normalise_array(@campaign.carousel_cards) || []
        width = (normalise_hash(@campaign.rich_card) || {}).fetch("cardWidth", "MEDIUM").upcase

        contents = cards.map do |card|
          entry = {}
          media = build_media(card)
          entry[:media] = media if media
          entry[:title] = render(card["title"]) if card["title"].present?
          entry[:description] = render(card["description"]) if card["description"].present?
          suggestions = build_suggestions(normalise_suggestions(card["suggestions"]))
          entry[:suggestions] = suggestions if suggestions&.any?
          entry
        end

        { type: "CAROUSEL", cardWidth: width, contents: contents }
      end

      def build_media(card)
        return nil unless card.is_a?(Hash)

        url = card["media_url"].presence || card["mediaUrl"].presence
        height = (card["media_height"] || card["mediaHeight"] || card["imageHeight"] || card["image_height"] || "MEDIUM").upcase
        return nil unless url

        { file: { url: url }, height: height }
      end

      # Normalise the suggestions column value into a flat Array of action
      # hashes. Accepts either a flat Array (this app's own
      # RcsTemplate/RcsCampaign shape) or a JSON string.
      def normalise_suggestions(val)
        raw = if val.is_a?(Array) || val.is_a?(Hash)
                val
              else
                begin
                  JSON.parse(val.to_s)
                rescue JSON::ParserError
                  nil
                end
              end

        return nil if raw.nil?

        if raw.is_a?(Array)
          raw
        elsif raw.is_a?(Hash)
          replies = (raw["replies"] || []).map { |r| r.merge("type" => "reply") }
          actions = raw["actions"] || []
          replies + actions
        end
      end

      # Six suggestion types (per this app's SUGGESTION_TYPE_OPTIONS); only
      # three reach Infobip. calendar, show_location, request_location are
      # stored but silently skipped -- Infobip has no equivalent action type.
      #
      # Field names as stored by this app's RcsTemplate content
      # (frontend/src/pages/admin-settings/templates/rcs/types.ts):
      #   reply            -> { type, label, value }            value = postback data
      #   open_url         -> { type, label, url, postback }
      #   dial             -> { type, label, phoneNumber, postback }
      #   calendar         -> { type, label, startTime, endTime, title, description }
      #   show_location    -> { type, label, latitude, longitude, locationLabel }
      #   request_location -> { type, label }
      #
      # Also accepts the canonical/Infobip format ({type, text, postbackData, ...})
      # so a hand-built payload isn't broken by this normalisation.
      def build_suggestions(items)
        return nil unless items.is_a?(Array)

        items.each_with_index.filter_map do |s, idx|
          next unless s.is_a?(Hash)

          text = s["text"].presence || s["label"].presence
          next unless text.present?

          raw_type = s["type"].to_s
          infobip_type = case raw_type
                         when "reply"
                           "REPLY"
                         when "open_url", "openUrl"
                           "OPEN_URL"
                         when "dial", "dialPhone"
                           "DIAL_PHONE"
                         when "calendar", "createCalendarEvent",
                              "show_location", "showLocation",
                              "request_location", "requestLocation"
                           nil
                         else
                           nil
                         end
          next if infobip_type.nil?

          postback_data = (s["postbackData"].presence ||
                           s["postback"].presence ||
                           (infobip_type == "REPLY" ? s["value"].presence : nil) ||
                           text ||
                           "action_#{idx}").to_s[0, 2048]

          entry = { type: infobip_type, text: text, postbackData: postback_data }

          case infobip_type
          when "OPEN_URL"
            url = s["url"].presence
            entry[:url] = url if url.present?
          when "DIAL_PHONE"
            phone = s["phoneNumber"].presence
            entry[:phoneNumber] = phone
            entry.compact!
          end

          entry
        end
      end

      def normalise_array(val)
        return val if val.is_a?(Array)
        return nil if val.nil?

        JSON.parse(val.to_s)
      rescue JSON::ParserError
        nil
      end

      def normalise_hash(val)
        return val if val.is_a?(Hash)
        return nil if val.nil?

        JSON.parse(val.to_s)
      rescue JSON::ParserError
        nil
      end
    end
  end
end
