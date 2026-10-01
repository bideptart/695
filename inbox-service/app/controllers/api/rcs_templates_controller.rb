# CRUD for Broadcasting > RCS > Templates. No pagination — matches the
# reference app's own Templates screen (a flat, filterable list with a
# top-line count, no page controls), and company-wide RCS template
# counts are expected to stay small.
#
# Backed by Broadcasting::RcsTemplate (table `bc_rcs_templates`) since
# the user's explicit "match Floatchat-web-app's schema exactly" pass
# (see DropLegacyRcsTables/CreateBcRcsTemplates) — that table's columns
# are flat (name/body_text/message_kind/rich_card/carousel_cards/
# suggestions/inbox_id), not the old `RcsTemplate`'s single `content`
# jsonb blob keyed by `channel_rcs_infobip_id`. This controller is the
# translation layer between those flat columns and the frontend's
# existing request/response shape (`template_type`, `channel_rcs_infobip_id`,
# `content: {...}`) so none of the template form components
# (text/rich-card/carousel-template-form.tsx, preview.tsx, index.tsx,
# send-rcs-view.tsx's templateToCampaignFields) needed to change:
#
#   text:      content: { message, suggestions }
#              <-> body_text: message, suggestions: suggestions
#   rich_card: content: { card_width, image_height, media_url, media_type,
#                          title, description, suggestions }
#              <-> rich_card: content minus suggestions, suggestions: suggestions,
#                  body_text: content.title (fallback: name)
#   carousel:  content: { card_width, image_height, cards: [...] }
#              <-> carousel_cards: content.cards,
#                  rich_card: { card_width, image_height } (carries the
#                  shared width/height the same way Broadcasting::Rcs::
#                  ContentBuilder already expects it on a campaign),
#                  body_text: first card's title (fallback: "N card carousel")
#
# `channel_rcs_infobip_id` <-> `inbox_id`: the reference links a template
# to the Inbox (its "registered brand"), not directly to the channel row
# — same translation Broadcasting::RcsCampaign's own `inbox_id` already
# needs, done here via the same brands index this controller's own
# `#brands` action already returns.
class Api::RcsTemplatesController < Api::BaseController
  before_action :set_rcs_template, only: %i[show update destroy]

  def index
    templates = Broadcasting::RcsTemplate.where(company_scope).includes(inbox: :channel).order(updated_at: :desc)
    templates = templates.where(message_kind: params[:template_type]) if params[:template_type].present?
    # A template with no brand assigned (inbox_id nil — see this model's
    # own header comment on why that's allowed) is meant to be usable
    # regardless of which brand is sending, not hidden the moment a
    # caller filters by one — so filtering by a brand includes both that
    # brand's own templates AND every brand-less one, rather than
    # excluding brand-less templates outright (a strict equality filter
    # would; Postgres treats every NULL as distinct from any value,
    # including the filter value itself).
    if params[:channel_rcs_infobip_id].present?
      inbox_id = inbox_id_for_channel(params[:channel_rcs_infobip_id])
      templates = templates.where(inbox_id: [inbox_id, nil])
    end
    templates = templates.where("name ILIKE ?", "%#{params[:search]}%") if params[:search].present?

    render_success(templates.map { |template| serialize(template) })
  end

  def show
    render_success serialize(@rcs_template)
  end

  # "Registered brand" options for the template form's brand select and
  # the list page's brand filter — every RCS-channel inbox this company
  # has, regardless of the sender-registration wizard's own `status`
  # (mirrors the reference's "Registered brand" gate: you need a sender
  # to target, not necessarily a fully-approved one, since this build's
  # RCS sending only requires `channel.configured?` — see
  # Channel::RcsInfobip#configured?).
  def brands
    inboxes = Inbox.where(company_scope.merge(channel_type: "Channel::RcsInfobip")).includes(:channel).order(:name)
    render_success(inboxes.map { |inbox| serialize_brand(inbox) })
  end

  def create
    template = Broadcasting::RcsTemplate.new(
      template_attrs_from_params.merge(company_uuid: Current.company_uuid, status: "approved"),
    )
    template.save!
    render_success serialize(template), status: :created
  end

  def update
    @rcs_template.update!(template_attrs_from_params)
    render_success serialize(@rcs_template.reload)
  end

  def destroy
    @rcs_template.destroy
    head :no_content
  end

  private

  def set_rcs_template
    @rcs_template = Broadcasting::RcsTemplate.where(company_scope).find(params[:id])
  end

  def inbox_id_for_channel(channel_rcs_infobip_id)
    Inbox.where(company_scope.merge(channel_type: "Channel::RcsInfobip", channel_id: channel_rcs_infobip_id)).pick(:id)
  end

  def rcs_template_params
    params.require(:rcs_template).permit(:name, :template_type, :channel_rcs_infobip_id, content: {})
  end

  # Translates the frontend's {name, template_type, channel_rcs_infobip_id,
  # content: {...}} request shape into Broadcasting::RcsTemplate's flat
  # columns — see this controller's own header comment for the exact
  # per-kind field mapping.
  def template_attrs_from_params
    p = rcs_template_params
    attrs = {}
    attrs[:name] = p[:name] if p.key?(:name)
    attrs[:message_kind] = p[:template_type] if p.key?(:template_type)
    if p.key?(:channel_rcs_infobip_id)
      attrs[:inbox_id] = p[:channel_rcs_infobip_id].present? ? inbox_id_for_channel(p[:channel_rcs_infobip_id]) : nil
    end

    if p.key?(:content)
      content = (p[:content] || {}).to_h.with_indifferent_access
      kind = attrs[:message_kind] || @rcs_template&.message_kind || "text"

      case kind
      when "rich_card"
        attrs[:rich_card] = content.slice(:card_width, :image_height, :media_url, :media_type, :title, :description)
        attrs[:suggestions] = content[:suggestions] || []
        attrs[:carousel_cards] = nil
        attrs[:body_text] = content[:title].presence || attrs[:name] || @rcs_template&.name
      when "carousel"
        cards = content[:cards] || []
        attrs[:carousel_cards] = cards
        attrs[:rich_card] = content.slice(:card_width, :image_height)
        attrs[:suggestions] = nil
        attrs[:body_text] = cards.first&.dig(:title).presence || "#{cards.size} card carousel"
      else
        attrs[:body_text] = content[:message] || ""
        attrs[:suggestions] = content[:suggestions] || []
        attrs[:rich_card] = nil
        attrs[:carousel_cards] = nil
      end
    end

    attrs
  end

  # Reverses #template_attrs_from_params so the response keeps the exact
  # shape the frontend's template forms/preview already read.
  def serialize(template)
    content = case template.message_kind
              when "rich_card"
                (template.rich_card || {}).merge("suggestions" => template.suggestions || [])
              when "carousel"
                {
                  "card_width" => template.rich_card&.dig("card_width"),
                  "image_height" => template.rich_card&.dig("image_height"),
                  "cards" => template.carousel_cards || [],
                }
              else
                { "message" => template.body_text, "suggestions" => template.suggestions || [] }
              end

    channel = template.inbox&.channel
    template.as_json(except: %i[message_kind rich_card carousel_cards inbox_id]).merge(
      "template_type" => template.message_kind,
      "channel_rcs_infobip_id" => channel&.id,
      "brand_name" => channel&.brand_name.presence || channel&.display_name,
      "content" => content,
    )
  end

  def serialize_brand(inbox)
    channel = inbox.channel
    {
      "channel_rcs_infobip_id" => channel.id,
      "inbox_id" => inbox.id,
      "name" => channel.brand_name.presence || channel.display_name.presence || inbox.name,
      "status" => channel.status,
      "infobip_sender_status" => channel.infobip_sender_status,
      "configured" => channel.configured?,
    }
  end
end
