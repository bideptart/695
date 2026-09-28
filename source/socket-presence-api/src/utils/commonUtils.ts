import { AuthRepository } from "@/repositories/AuthRepository";
import { NotificationRepository } from "@/repositories/NotificationRepository";
import { AdminNotificationRepository } from "@/repositories/AdminNotificationRepository";
import { CampaignRepository } from "@/repositories/CampaignRepository";

import { SmsController } from "@/controllers/SmsController";
const sms = new SmsController();

export const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

export const subjectHandlerMap = (subject: string) => {
  const handlerMap: any = {
    "user.connect": AuthRepository.socketConnectQueue,
    "user.activity.list": AuthRepository.userActivityListNew,
    "user.presence.list": AuthRepository.userPresenceList,
    "user.presence.update": AuthRepository.userPresenceUpdate,
    "user.meet.status.update": AuthRepository.userMeetStatusUpdate,
    "user.notification.list": NotificationRepository.notificationList,
    "user.notification.status": NotificationRepository.notificationStatus,
    "user.notification.delete": NotificationRepository.deleteNotification,
    "user.department.activity.list": AuthRepository.departmentActivityList,
    "user.get.inbound.sms.count.new": AuthRepository.getInboundSMSCountNew,
    "user.update.inbound.sms.count.new":
      AuthRepository.updateInboundSMSCountNew,
    "user.disconnect": AuthRepository.socketDisconnectQueue,
    "user.validate.active.connection": AuthRepository.validateActiveConnection,
    "user.call.activity": AuthRepository.callActivity,
    "user.push.inbound.sms": sms.pushInboundSMS,
    "user.notification.send": sms.notificationSend,
    "user.admin.notification": AdminNotificationRepository.create,
    "user.admin.notification.status": AdminNotificationRepository.status,
    // "user.notification.setting.update": sms.notificationSettingUpdate,
    "user.handle.queue.task": AuthRepository.handleQueueTask,
    "user.publish.general.event": AuthRepository.publishGeneralEvent,
    "user.account.delete": AuthRepository.accountDelete,
    "user.role.change.event": AuthRepository.roleChangeEvent,
    "user.change.video.status": AuthRepository.prosodyEvents,
    "user.save.video.transcription": AuthRepository.saveVideoTranscription,
    //Campaign Section
    "campaign.agent.activity.action":
      CampaignRepository.campaignAgentActivityAction,
    "user.campaign.event.logs": AuthRepository.campaignEventLogs,
    "user.campaign.running.members": AuthRepository.getRunningCampaignLogs,
    "user.meeting.participant.user.insert":
      AuthRepository.userMeetingParticipantUpdate,
    "user.campaign.live.call": AuthRepository.userLiveCall,
    "user.session.info": AuthRepository.userSessionInfo,
  };

  return handlerMap[subject];
};
