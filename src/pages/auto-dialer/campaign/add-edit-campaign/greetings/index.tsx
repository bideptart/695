import { GreetingItem, useGetGreetings } from '@/hooks/common';
import CommonGreetingNotification from '@/components/common-greetings';

const GreetingNotification = () => {
  const { greetingList } = useGetGreetings();

  const optionsData: Record<string, GreetingItem[]> = {
    hold: greetingList,
    no_agent_available: greetingList,
  };

  const mediaOptionsGreetingNotifications: {
    name: string;
    placeholder: string;
    label: string;
  }[] = [
    {
      name: 'hold',
      placeholder: 'On Hold Music',
      label: 'On hold music',
    },
    {
      name: 'no_agent_available',
      placeholder: 'Abandoned-call message',
      label: 'If nobody is free to take an answered call (say who called and give a number)',
    },
  ];

  return (
    <CommonGreetingNotification
      {...{ mediaOptionsGreetingNotifications, optionsData }}
      customClass="h-[calc(100vh_-_22.5rem)]"
    />
  );
};

export default GreetingNotification;
