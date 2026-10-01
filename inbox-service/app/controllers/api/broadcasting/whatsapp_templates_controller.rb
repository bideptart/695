# Broadcasting > WhatsApp > Templates.
#
# Two providers, same UI:
#   - Meta Cloud / Embedded Signup → Channel::Whatsapp + Broadcasting::WhatsappMessageTemplate
#     (submit → Meta Graph; Meta reviews — no Floatchat super-admin step)
#   - Twilio WhatsApp → Channel::TwilioSms(medium: whatsapp) + Broadcasting::TwilioWhatsappTemplate
#     (submit → Twilio Content API + WhatsApp approval request; Twilio/Meta
#     review on Twilio's side — no Floatchat super-admin step)
#
# Member actions require `provider=meta|twilio` so the two tables' numeric
# ids never collide.
class Api::Broadcasting::WhatsappTemplatesController < Api::BaseController
  before_action :set_template, only: %i[show update destroy submit]
  before_action :set_channel_for_write, only: %i[create sync]

  def index
    page = [params.fetch(:page, 1).to_i, 1].max
    limit = [[params.fetch(:limit, 25).to_i, 1].max, 200].min
    search = params[:search].presence || filter_name

    meta_scope = Broadcasting::WhatsappMessageTemplate.where(company_scope).includes(:channel_whatsapp)
    meta_scope = meta_scope.where(channel_whatsapp_id: params[:channel_whatsapp_id]) if params[:channel_whatsapp_id].present?
    meta_scope = meta_scope.where("name ILIKE ?", "%#{search}%") if search.present?

    twilio_scope = Broadcasting::TwilioWhatsappTemplate.where(company_scope).includes(:channel_twilio_sms)
    twilio_scope = twilio_scope.where(channel_twilio_sms_id: params[:channel_twilio_sms_id]) if params[:channel_twilio_sms_id].present?
    twilio_scope = twilio_scope.where("name ILIKE ?", "%#{search}%") if search.present?

    # Optional single-provider filter from the number picker.
    case params[:provider].to_s
    when "meta"
      twilio_scope = twilio_scope.none
    when "twilio"
      meta_scope = meta_scope.none
    end

    rows = meta_scope.map { |t| serialize_meta(t) } + twilio_scope.map { |t| serialize_twilio(t) }
    rows.sort_by! { |r| r["updated_at"].to_s }.reverse!

    total = rows.size
    page_rows = rows.slice((page - 1) * limit, limit) || []

    render_success(
      {
        message: "Success",
        result: {
          rows: page_rows,
          total: total,
          totalPages: [(total.to_f / limit).ceil, 1].max,
          currentPage: page,
          limit: limit,
        },
      },
    )
  end

  # Meta Cloud + Twilio WhatsApp numbers for the template form select.
  def channels
    meta = Channel::Whatsapp.where(company_scope).order(:phone_number).map do |c|
      {
        "id" => c.id,
        "provider" => "meta",
        "channel_whatsapp_id" => c.id,
        "phone_number" => c.phone_number,
        "display_phone_number" => c.phone_number,
        "label" => "#{c.phone_number} (Meta)",
      }
    end

    twilio = Channel::TwilioSms.where(company_scope).whatsapp.order(:phone_number).map do |c|
      number = c.phone_number.presence || c.messaging_service_sid
      {
        "id" => c.id,
        "provider" => "twilio",
        "channel_twilio_sms_id" => c.id,
        "phone_number" => number,
        "display_phone_number" => number,
        "label" => "#{number} (Twilio)",
      }
    end

    render_success(meta + twilio)
  end

  def show
    render_success serialize_current
  end

  def create
    if @provider == "twilio"
      template = Broadcasting::TwilioWhatsappTemplate.new(
        create_attrs.merge(channel_twilio_sms_id: @channel.id, status: "draft"),
      )
      template.save!
      render_success serialize_twilio(template), status: :created
    else
      template = Broadcasting::WhatsappMessageTemplate.new(
        create_attrs.merge(channel_whatsapp_id: @channel.id, status: "draft"),
      )
      template.save!
      render_success serialize_meta(template), status: :created
    end
  rescue ActiveRecord::RecordNotUnique, ActiveRecord::RecordInvalid => e
    render json: { success: false, message: duplicate_or_invalid_message(e) }, status: :unprocessable_entity
  end

  def update
    if %w[pending approved].include?(@template.status.to_s.downcase)
      return render json: {
        success: false,
        message: "This template can not be edited once submitted. Delete and re-create it instead.",
      }, status: :unprocessable_entity
    end

    @template.update!(update_attrs)
    render_success serialize_current
  rescue ActiveRecord::RecordNotUnique, ActiveRecord::RecordInvalid => e
    render json: { success: false, message: duplicate_or_invalid_message(e) }, status: :unprocessable_entity
  end

  def destroy
    if @provider == "twilio"
      Broadcasting::Whatsapp::TwilioTemplateDeleteService.new(template: @template).perform
    else
      Broadcasting::Whatsapp::TemplateDeleteService.new(template: @template).perform
    end
    render json: { success: true, message: "WhatsApp template deleted successfully" }
  rescue Broadcasting::Whatsapp::TemplateDeleteService::DeleteError,
         Broadcasting::Whatsapp::TwilioTemplateDeleteService::DeleteError => e
    render json: { success: false, message: e.message }, status: :bad_gateway
  end

  # Submit for provider-side review only:
  #   meta   → Meta Graph (Meta reviews)
  #   twilio → Twilio Content API + approval request (Twilio/WhatsApp review)
  # Never an in-app / super-admin approval gate.
  def submit
    unless %w[draft rejected].include?(@template.status.to_s.downcase)
      return render json: { success: false, message: "Only draft or rejected templates can be submitted." }, status: :unprocessable_entity
    end

    if @provider == "twilio"
      template = Broadcasting::Whatsapp::TwilioTemplateSubmitService.new(template: @template).perform
      render_success serialize_twilio(template)
    else
      template = Broadcasting::Whatsapp::TemplateSubmitService.new(template: @template).perform
      render_success serialize_meta(template)
    end
  rescue Broadcasting::Whatsapp::TemplateSubmitService::SubmitError,
         Broadcasting::Whatsapp::TwilioTemplateSubmitService::SubmitError => e
    render json: { success: false, message: e.message }, status: :bad_gateway
  end

  def sync
    if @provider == "twilio"
      templates = Broadcasting::Whatsapp::TwilioTemplateSyncService.new(channel: @channel).perform
    else
      templates = Broadcasting::Whatsapp::TemplateSyncService.new(channel: @channel).perform
    end
    render_success({ updated: templates.size, total: templates.size })
  end

  private

  def provider_param
    params[:provider].presence || params.dig(:whatsapp_template, :provider).presence || "meta"
  end

  def set_template
    @provider = provider_param.to_s
    @template =
      if @provider == "twilio"
        Broadcasting::TwilioWhatsappTemplate.where(company_scope).find(params[:id])
      else
        Broadcasting::WhatsappMessageTemplate.where(company_scope).find(params[:id])
      end
  end

  def set_channel_for_write
    @provider = provider_param.to_s
    if @provider == "twilio"
      channel_id = params[:channel_twilio_sms_id].presence || params.dig(:whatsapp_template, :channel_twilio_sms_id)
      @channel = Channel::TwilioSms.where(company_scope).whatsapp.find(channel_id)
    else
      channel_id = params[:channel_whatsapp_id].presence || params.dig(:whatsapp_template, :channel_whatsapp_id)
      @channel = Channel::Whatsapp.where(company_scope).find(channel_id)
    end
  end

  def create_attrs
    {
      company_uuid: Current.company_uuid,
      name: permitted_template[:name],
      language: permitted_template[:language],
      category: permitted_template[:category],
      components: permitted_template[:components] || [],
    }
  end

  def update_attrs
    permitted_template.slice(:name, :language, :category, :components).compact
  end

  def permitted_template
    raw = params[:whatsapp_template].presence || params
    permitted = raw.permit(
      :provider, :channel_whatsapp_id, :channel_twilio_sms_id,
      :name, :language, :category, components: []
    )
    if raw[:components].present?
      permitted[:components] = raw[:components].map { |c| c.permit! }
    end
    permitted
  end

  def filter_name
    filters = params[:filter]
    return nil unless filters.is_a?(Array)

    entry = filters.find { |f| f[:key].to_s == "name" || f["key"].to_s == "name" }
    entry && (entry[:value].presence || entry["value"].presence)
  end

  def duplicate_or_invalid_message(error)
    if error.is_a?(ActiveRecord::RecordInvalid) && error.record.errors[:name].present?
      "A template with this name already exists for this number."
    elsif error.is_a?(ActiveRecord::RecordNotUnique)
      "A template with this name already exists for this number."
    else
      error.message
    end
  end

  def serialize_current
    @provider == "twilio" ? serialize_twilio(@template) : serialize_meta(@template)
  end

  def serialize_meta(template)
    channel = template.channel_whatsapp
    template.as_json.merge(
      "provider" => "meta",
      "channel_whatsapp_id" => template.channel_whatsapp_id,
      "display_phone_number" => channel&.phone_number,
      "phone_number" => channel&.phone_number,
    )
  end

  def serialize_twilio(template)
    channel = template.channel_twilio_sms
    number = channel&.phone_number.presence || channel&.messaging_service_sid
    template.as_json.merge(
      "provider" => "twilio",
      "channel_twilio_sms_id" => template.channel_twilio_sms_id,
      "display_phone_number" => number,
      "phone_number" => number,
    )
  end
end
