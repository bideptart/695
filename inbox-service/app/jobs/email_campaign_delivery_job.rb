# Per-recipient broadcast send. Thin port of
# Broadcasting::EmailBroadcastWorker — creates/reuses a conversation,
# SMTP-delivers via the email inbox, records an outgoing Message.
#
# Routed into the company's lane (Broadcasting::Lanes) by
# EmailCampaigns::BulkSendService, off the plain `broadcasting` queue and
# off `deliveries` entirely -- same isolation SMS/RCS/WhatsApp broadcast
# jobs get, so a large email campaign can't starve a one-off agent reply on
# `deliveries` or another company's broadcast lane. Paced against
# Broadcasting::CompanyRateLimiter's :email budget, a generic SMTP
# send-rate guess (actual provider caps vary widely) rather than a hard
# provider-enforced limit like RCS/WhatsApp's.
class EmailCampaignDeliveryJob < ApplicationJob
  queue_as :broadcasting

  def perform(recipient_id)
    recipient = EmailCampaignRecipient.find_by(id: recipient_id)
    return unless recipient&.status_pending?

    claimed = EmailCampaignRecipient.where(id: recipient_id, status: "pending").update_all(status: "sending")
    return unless claimed.positive?

    recipient.reload
    campaign = recipient.email_campaign
    if campaign.blank? || campaign.status_cancelled?
      recipient.update!(status: "rejected", bounce_reason: "Campaign cancelled")
      return
    end

    unless Broadcasting::CompanyRateLimiter.allow?(recipient.company_uuid, :email)
      requeue_rate_limited(recipient)
      return
    end

    subject, html_body = render_content(campaign, recipient)

    # SMTP first — conversation/message mirroring must not block delivery
    # (display_id races previously marked recipients rejected before send).
    EmailCampaigns::SmtpDeliveryService.new(
      channel: campaign.inbox.channel,
      from_name: campaign.from_name,
      from_email: campaign.from_email,
      reply_to: campaign.reply_to.presence || campaign.from_email,
      to_email: recipient.email,
      to_name: recipient.name,
      subject: subject,
      html_body: html_body,
      unsubscribe_token: recipient.unsubscribe_token,
    ).perform

    conversation = find_or_create_conversation(campaign, recipient)
    record_success(recipient, campaign, subject, html_body, conversation)
  rescue StandardError => e
    record_failure(recipient, e) if recipient
  end

  private

  # Mirrors Broadcasting::Sms::BroadcastSendJob#requeue_rate_limited -- back
  # to 'pending' (not left 'sending') and re-enqueued a second later in this
  # same company's lane.
  def requeue_rate_limited(recipient)
    EmailCampaignRecipient.where(id: recipient.id, status: "sending").update_all(status: "pending", updated_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
    self.class.set(queue: Broadcasting::Lanes.queue_for(recipient.company_uuid), wait: 1.second).perform_later(recipient.id)
  end

  def render_content(campaign, recipient)
    variables = build_variables(recipient)
    subject = EmailCampaigns::VariableRenderer.render(campaign.subject, variables)
    html_body = EmailCampaigns::VariableRenderer.render(campaign.body_html, variables)
    [subject, html_body]
  end

  def build_variables(recipient)
    base = ENV.fetch("INBOX_API_PUBLIC_URL", ENV.fetch("FRONTEND_URL", "http://localhost:3000"))
    unsub_url = "#{base.to_s.chomp('/')}/api/public/email_unsubscribe/#{recipient.unsubscribe_token}"
    unsubscribe_link = %(<a href="#{unsub_url}">Unsubscribe</a>)

    stored = (recipient.variables || {}).transform_keys(&:to_s)
    derived_name = recipient.name.presence ||
                   [stored["first_name"], stored["last_name"]].map(&:presence).compact.join(" ").presence ||
                   recipient.email.split("@").first.to_s.tr("._+-", " ").split.map(&:capitalize).join(" ")

    first_name = stored["first_name"].presence || stored["firstName"].presence || derived_name.split.first.to_s
    last_name = stored["last_name"].presence || stored["lastName"].presence || derived_name.split.drop(1).join(" ")
    company = stored["company_name"].presence || stored["companyName"].presence || stored["company"].presence || ""
    phone = stored["phone"].presence || stored["phone_number"].presence || stored["phoneNumber"].presence || ""

    stored.merge(
      "email" => recipient.email,
      "name" => derived_name,
      "first_name" => first_name,
      "last_name" => last_name,
      "firstName" => first_name,
      "lastName" => last_name,
      "fullName" => derived_name,
      "company_name" => company,
      "companyName" => company,
      "company" => company,
      "phone" => phone,
      "phone_number" => phone,
      "phoneNumber" => phone,
      "unsubscribe" => unsubscribe_link,
      "unsubscribe_url" => unsub_url,
      "unsubscribeUrl" => unsub_url,
    )
  end

  def find_or_create_conversation(campaign, recipient)
    inbox = campaign.inbox
    return unless inbox

    InboundMessageBuilder.find_or_create_conversation!(
      inbox,
      contact_uuid: recipient.email,
      source_id: recipient.email,
      identifier_type: :email,
      display_name: recipient.name.presence || recipient.email,
    )
  rescue StandardError => e
    Rails.logger.warn("[EmailCampaignDeliveryJob] find_or_create_conversation failed (non-fatal): #{e.message}")
    nil
  end

  def record_success(recipient, campaign, subject, html_body, conversation)
    recipient.update!(status: "sent", sent_at: Time.current)
    campaign.increment!(:sent_count)
    create_message_record(campaign, recipient, subject, html_body, conversation)
    finalize_campaign(campaign)
  end

  def create_message_record(campaign, recipient, subject, html_body, conversation)
    return unless conversation

    source_id = "email_campaign_recipient_#{recipient.id}"
    return if Message.exists?(inbox_id: campaign.inbox_id, source_id: source_id)

    plain = html_body.to_s.gsub(/<[^>]+>/, " ").squish
    Message.create!(
      company_uuid: campaign.company_uuid,
      inbox_id: campaign.inbox_id,
      conversation_id: conversation.id,
      sender_type: "agent",
      sender_uuid: campaign.created_by_user_uuid,
      content: plain.presence || subject,
      source_id: source_id,
      message_type: :outgoing,
      content_type: "text",
      status: "sent",
      additional_attributes: {
        email: { subject: subject, from: [campaign.from_email], to: [recipient.email] },
        email_campaign_id: campaign.id,
      },
    )
  rescue StandardError => e
    Rails.logger.warn("[EmailCampaignDeliveryJob] create_message_record failed (non-fatal): #{e.message}")
  end

  def record_failure(recipient, error)
    recipient.update!(status: "rejected", bounce_reason: error.message.to_s.truncate(500))
    campaign = recipient.email_campaign
    campaign.increment!(:failed_count)
    finalize_campaign(campaign)
  end

  def finalize_campaign(campaign)
    campaign.reload
    done = campaign.sent_count + campaign.failed_count
    return unless done >= campaign.total_recipients && campaign.total_recipients.positive?
    return unless campaign.status_sending? || campaign.status_preparing?

    final_status = campaign.sent_count.zero? ? "failed" : "sent"
    campaign.update!(status: final_status, completed_at: Time.current)
  rescue StandardError => e
    Rails.logger.error("[EmailCampaignDeliveryJob] finalize_campaign failed for campaign=#{campaign.id}: #{e.message}")
  end
end
