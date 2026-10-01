# New (no reference-app equivalent — Floatchat-web-app's CascadeStackWorker
# called providers directly). Sends one cascade attempt's message by
# delegating to the same single-recipient entry points each channel's own
# broadcast job already uses, rather than duplicating provider logic here.
# See Broadcasting::CascadeStack's header comment for each channel's
# `config` shape.
#
# Returns { provider_message_id:, inbox_id:, resolved_status: } —
# resolved_status is nil for async channels (rcs/whatsapp/sms, resolved
# later via DLR webhook/timeout) or "delivered"/"failed" for email, which
# has no async delivery receipt in this build and must resolve immediately.
module Broadcasting
  module Cascade
    class Dispatcher
      class DispatchError < StandardError; end

      def initialize(stack:, recipient:, attempt_token:)
        @stack = stack
        @config = stack.config || {}
        @recipient = recipient
        @attempt_token = attempt_token
      end

      def call
        case @stack.channel
        when "rcs" then dispatch_rcs
        when "whatsapp" then dispatch_whatsapp
        when "sms" then dispatch_sms
        when "email" then dispatch_email
        else raise DispatchError, "Unknown cascade channel #{@stack.channel}"
        end
      end

      private

      def dispatch_rcs
        raise DispatchError, "Recipient has no phone number" if @recipient.contact_number.blank?

        inbox = Inbox.find(@config["inbox_id"])
        channel = inbox.channel
        raise DispatchError, "Inbox #{inbox.id} is not an RCS channel" unless channel.is_a?(Channel::RcsInfobip)

        body = rcs_body(inbox)
        provider_message_id = channel.send_broadcast_content!(to: @recipient.contact_number, content: { type: "TEXT", text: body })
        { provider_message_id: provider_message_id, inbox_id: inbox.id, resolved_status: nil }
      end

      def rcs_body(inbox)
        if (template_id = @config["template_id"]).present?
          Broadcasting::RcsTemplate.find_by(id: template_id, inbox_id: inbox.id)&.body_text.to_s
        else
          @config["body_text"].to_s
        end
      end

      def dispatch_whatsapp
        raise DispatchError, "Recipient has no phone number" if @recipient.contact_number.blank?

        if @config["provider"] == "twilio"
          dispatch_whatsapp_twilio
        else
          dispatch_whatsapp_meta
        end
      end

      def dispatch_whatsapp_meta
        channel = Channel::Whatsapp.find(@config["channel_whatsapp_id"])
        service = WhatsappCloudApiService.new(channel: channel)
        provider_message_id =
          if @config["kind"] == "template"
            template = Broadcasting::WhatsappMessageTemplate.find(@config["template_id"])
            service.send_broadcast_template!(to: @recipient.contact_number, template: template, variables: @config["template_variables"] || {})
          else
            service.send_broadcast_text!(to: @recipient.contact_number, text: @config["body_text"].to_s)
          end
        { provider_message_id: provider_message_id, inbox_id: channel.inbox&.id, resolved_status: nil }
      end

      def dispatch_whatsapp_twilio
        channel = Channel::TwilioSms.find(@config["channel_twilio_sms_id"])
        service = TwilioSmsService.new(channel: channel)
        provider_message_id =
          if @config["kind"] == "template"
            template = Broadcasting::TwilioWhatsappTemplate.find(@config["template_id"])
            service.send_broadcast_template!(to: @recipient.contact_number, template: template, variables: @config["template_variables"] || {})
          else
            service.send_broadcast_text!(to: @recipient.contact_number, text: @config["body_text"].to_s)
          end
        { provider_message_id: provider_message_id, inbox_id: channel.inbox&.id, resolved_status: nil }
      end

      # SMS cascade steps are fire-and-forget via smpp-gateway, same as every
      # other SMS broadcast in this app -- the send call itself only confirms
      # submission, not delivery. `recipient_id` is a correlation token (not a
      # real SmsRecipient row) so Webhooks::SmppGatewayEventsJob can route the
      # later submit/DLR events back to this attempt -- see that job's own
      # cascade-prefix handling.
      def dispatch_sms
        raise DispatchError, "Recipient has no phone number" if @recipient.contact_number.blank?

        sender = Broadcasting::SmsSenderId.find(@config["sms_sender_id_id"])
        entity = sender.dlt_entity
        template = @config["sms_template_id"].present? ? Broadcasting::SmsTemplate.find_by(id: @config["sms_template_id"]) : nil

        SmppGatewaySendService.new.send_batch(messages: [{
          recipient_id: "cascade-#{@attempt_token}",
          from: sender.sender_id.presence || sender.header.presence || "SMS",
          to: @recipient.contact_number,
          text: @config["body"].to_s,
          gateway_id: SmppGatewaySendService.new.pick_gateway_id,
          pe_id: entity&.entity_id,
          template_id: template&.dlt_template_id,
        }])
        { provider_message_id: nil, inbox_id: nil, resolved_status: nil }
      end

      # No async delivery receipt for direct SMTP sends in this build --
      # resolve immediately rather than waiting for the stack's timeout.
      def dispatch_email
        raise DispatchError, "Recipient has no email address" if @recipient.contact_email.blank?

        inbox = Inbox.find(@config["inbox_id"])
        channel = inbox.channel
        raise DispatchError, "Inbox #{inbox.id} is not an Email channel" unless channel.is_a?(Channel::Email)

        EmailCampaigns::SmtpDeliveryService.new(
          channel: channel,
          from_name: @config["from_name"].to_s,
          from_email: @config["from_email"].to_s,
          reply_to: @config["reply_to"],
          to_email: @recipient.contact_email,
          to_name: @recipient.contact_name,
          subject: @config["subject"].to_s,
          html_body: @config["body_html"].to_s,
          unsubscribe_token: nil
        ).perform
        { provider_message_id: nil, inbox_id: inbox.id, resolved_status: "delivered" }
      rescue StandardError => e
        raise DispatchError, e.message
      end
    end
  end
end
