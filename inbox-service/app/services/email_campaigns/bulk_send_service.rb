# Parses recipients_raw, skips unsubscribes, creates pending recipient
# rows, and enqueues EmailCampaignDeliveryJob per recipient. Thin port of
# Broadcasting::Email::BulkSendService without wallet charge / coverage.
#
# recipients_raw accepts either a JSON array of profiles
#   [{email, first_name, last_name, company_name, phone}, ...]
# (named chips from the FE picker) or a legacy newline/comma email list.
# Profile fields land on EmailCampaignRecipient#variables so
# {{first_name}} / {{company}} / {{phone}} etc. render at send time.
#
# Per-recipient delivery jobs are routed into the company's lane
# (Broadcasting::Lanes), same as SMS/RCS/WhatsApp -- see
# EmailCampaignDeliveryJob's header comment for why (queue isolation from
# `deliveries`) and Broadcasting::CompanyRateLimiter's :email budget for the
# pacing itself.
class EmailCampaigns::BulkSendService
  MAX_RECIPIENTS = 5_000

  def initialize(campaign:)
    @campaign = campaign
  end

  def call
    validate!
    return already_processing_result unless claim_for_preparation!

    create_recipients!
    if recipients.empty?
      @campaign.update!(status: "failed", completed_at: Time.current, total_recipients: 0)
      return { success: false, error: "No eligible recipients" }
    end

    @campaign.update!(status: "sending", started_at: Time.current, total_recipients: recipients.size)
    { success: true, campaign: @campaign }
  rescue StandardError => e
    @campaign.update!(status: "failed", completed_at: Time.current)
    { success: false, error: e.message }
  end

  def recipients
    @recipients ||= begin
      profiles = parse_profiles(@campaign.recipients_raw)
      profiles
        .reject { |p| EmailUnsubscribe.suppressed?(@campaign.company_uuid, p[:email]) }
        .then { |list| dedupe_by_email(list) }
    end
  end

  private

  def validate!
    inbox = @campaign.inbox
    channel = inbox&.channel
    raise "An email inbox with SMTP enabled is required" unless inbox&.channel_type == "Channel::Email" && channel&.smtp_enabled?
    raise "Recipient count #{recipients.size} exceeds limit of #{MAX_RECIPIENTS}" if recipients.size > MAX_RECIPIENTS
    raise "At least one recipient is required" if recipients.empty?
  end

  def claim_for_preparation!
    EmailCampaign.where(id: @campaign.id, status: "queued").update_all(status: "preparing").positive?
  end

  def already_processing_result
    { success: false, error: "Campaign is already being processed" }
  end

  # Accepts either a JSON array of {email, first_name, ...} (named chips)
  # or the legacy newline/comma email list (raw addresses → blank name vars).
  def parse_profiles(raw)
    return [] if raw.blank?

    trimmed = raw.to_s.strip
    if trimmed.start_with?("[")
      parse_json_profiles(trimmed)
    else
      parse_raw_emails(trimmed)
    end
  end

  def parse_json_profiles(json)
    rows = JSON.parse(json)
    return parse_raw_emails(json) unless rows.is_a?(Array)

    rows.filter_map do |row|
      next unless row.is_a?(Hash)

      email = extract_email(row["email"] || row[:email])
      next if email.blank?

      first = (row["first_name"] || row["firstName"] || "").to_s
      last = (row["last_name"] || row["lastName"] || "").to_s
      company = (row["company_name"] || row["companyName"] || row["company"] || "").to_s
      phone = (row["phone"] || row["phone_number"] || row["phoneNumber"] || "").to_s.strip.gsub(/\s+/, "")

      {
        email: email,
        first_name: first,
        last_name: last,
        company_name: company,
        phone: phone,
      }
    end
  rescue JSON::ParserError
    # Looks like JSON but isn't — treat as a legacy email list instead of
    # returning [] and failing the campaign with "no recipients".
    parse_raw_emails(json)
  end

  def parse_raw_emails(raw)
    raw.split(/[\n,;]+/).filter_map do |token|
      email = extract_email(token)
      next if email.blank?

      { email: email, first_name: "", last_name: "", company_name: "", phone: "" }
    end
  end

  def extract_email(token)
    return nil if token.blank?

    token = token.to_s.strip
    email = (token.match(/<([^>]+)>/)&.captures&.first || token).downcase.strip
    return nil if email.blank?
    return nil unless email.match?(URI::MailTo::EMAIL_REGEXP)

    email
  end

  # Keep the richer profile when the same address appears more than once
  # (e.g. paste + contact picker, or group + CSV).
  def dedupe_by_email(profiles)
    by_email = {}
    profiles.each do |profile|
      email = profile[:email]
      existing = by_email[email]
      by_email[email] = if existing
                          merge_profile(existing, profile)
                        else
                          profile
                        end
    end
    by_email.values
  end

  def merge_profile(a, b)
    {
      email: a[:email],
      first_name: a[:first_name].presence || b[:first_name].to_s,
      last_name: a[:last_name].presence || b[:last_name].to_s,
      company_name: a[:company_name].presence || b[:company_name].to_s,
      phone: a[:phone].presence || b[:phone].to_s,
    }
  end

  def create_recipients!
    recipients.each do |profile|
      display_name = [profile[:first_name], profile[:last_name]].map(&:presence).compact.join(" ").presence ||
                     profile[:email].split("@").first.to_s.tr("._+-", " ").split.map(&:capitalize).join(" ")

      rec = @campaign.recipients.create!(
        company_uuid: @campaign.company_uuid,
        email: profile[:email],
        name: display_name,
        variables: recipient_variables(profile),
        status: "pending",
      )
      EmailCampaignDeliveryJob.set(queue: Broadcasting::Lanes.queue_for(@campaign.company_uuid)).perform_later(rec.id)
    end
  end

  def recipient_variables(profile)
    company = profile[:company_name].to_s
    phone = profile[:phone].to_s
    {
      "first_name" => profile[:first_name].to_s,
      "last_name" => profile[:last_name].to_s,
      "company_name" => company,
      "company" => company,
      "phone" => phone,
      "phone_number" => phone,
      "email" => profile[:email].to_s,
    }
  end
end
