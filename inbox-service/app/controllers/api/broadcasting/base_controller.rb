# Shared base for tenant-facing Broadcasting controllers (SMS today).
# WhatsApp controllers also live under Api::Broadcasting but use the
# compact `class Api::Broadcasting::… < Api::BaseController` form.
#
# IMPORTANT: defining `Api::Broadcasting` makes every `Broadcasting::X`
# reference *inside any nested `module Api`* resolve to
# `Api::Broadcasting::X` first. Re-export domain constants here so that
# lookup succeeds (prefer `::Broadcasting::X` in new nested-module code).
module Api
  module Broadcasting
    DltEntity = ::Broadcasting::DltEntity
    SmsSenderId = ::Broadcasting::SmsSenderId
    SmsTemplate = ::Broadcasting::SmsTemplate
    SmsCampaign = ::Broadcasting::SmsCampaign
    SmsRecipient = ::Broadcasting::SmsRecipient
    WhatsappCampaign = ::Broadcasting::WhatsappCampaign
    WhatsappRecipient = ::Broadcasting::WhatsappRecipient
    WhatsappMessageTemplate = ::Broadcasting::WhatsappMessageTemplate
    TwilioWhatsappTemplate = ::Broadcasting::TwilioWhatsappTemplate

    module Sms
      CampaignSendService = ::Broadcasting::Sms::CampaignSendService
      CampaignProgressService = ::Broadcasting::Sms::CampaignProgressService
      ScheduledDispatchService = ::Broadcasting::Sms::ScheduledDispatchService
      MessageVariableRenderer = ::Broadcasting::Sms::MessageVariableRenderer
      BroadcastSendJob = ::Broadcasting::Sms::BroadcastSendJob
      ScheduleCampaignJob = ::Broadcasting::Sms::ScheduleCampaignJob
      DispatchDueCampaignsJob = ::Broadcasting::Sms::DispatchDueCampaignsJob
    end

    class BaseController < Api::BaseController
    end
  end
end
