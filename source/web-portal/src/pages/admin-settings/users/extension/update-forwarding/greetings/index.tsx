import CommonGreetingNotification from '@/components/common-greetings';
import { GreetingItem, useGetGreetings } from '@/hooks/common';




const GreetingNotification = ({customClass}: any) => {
  const { greetingList, voicemailList } = useGetGreetings();

  const optionsData: Record<string, GreetingItem[]> = {
    welcome_greeting: greetingList,
    on_hold: greetingList,
    on_hold_music: greetingList,
    ring_tone: greetingList,
    voicemail: voicemailList,
  };


  const mediaOptionsGreetingNotifications = [
    {
      name: 'welcome_greeting',
      placeholder: 'Welcome',
      label: 'welcome',
      icon: 'MessageStrokIcon',
      iconClass: 'h-5 w-5 text-primary',
    },
    {
      name: 'on_hold_music',
      placeholder: 'On Hold Music',
      label: 'on hold music',
      icon: 'HoldMusicIcon',
      iconClass: 'h-5 w-5 text-orange-500',
    },
    {
      name: 'voicemail',
      placeholder: 'Voicemail',
      label: 'voicemail',
      icon: 'VoicemailborderIcon',
      iconClass: 'h-5 w-5 text-green-500',
    },
    {
      name: 'ring_tone',
      placeholder: 'Ring Tone',
      label: 'ring tone',
      icon: 'RingtoneIcon',
      iconClass: 'h-4 w-4 text-purple-500',
    },
  ].filter(Boolean) as {
    name: string;
    placeholder: string;
    label: string;
    icon: any;
    iconClass: string;
  }[];


  return (
   <CommonGreetingNotification {...{ mediaOptionsGreetingNotifications, optionsData }} customClass={customClass}/>
  );
};

export default GreetingNotification;
