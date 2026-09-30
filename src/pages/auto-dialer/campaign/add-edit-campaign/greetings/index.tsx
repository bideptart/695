import { GreetingItem, useGetGreetings } from '@/hooks/common';
import CommonGreetingNotification from '@/components/common-greetings';

/**
 * What an outbound campaign's customers hear.
 *
 * The three slots the dialer service and the switch already read from
 * `settings.media` - and which campaign-mappers.ts has always saved and read
 * back - but which no wizard tab mounted, so every campaign shipped with them
 * empty and the switch fell through to its own stock prompts. On 13 Sep a live
 * outbound test played "to wait, stay on the line", then "please return our
 * call at" followed by the caller ID read out digit by digit.
 *
 * Mounted on the Hours & recording step, which already owns what happens to a
 * call rather than who is called. The Inbound step keeps its own welcome and
 * hold for inbound campaigns.
 */
const GreetingNotification = ({ customClass = 'h-auto' }: { customClass?: string }) => {
  const { greetingList } = useGetGreetings();

  const optionsData: Record<string, GreetingItem[]> = {
    welcome: greetingList,
    hold: greetingList,
    no_agent_available: greetingList,
  };

  const mediaOptionsGreetingNotifications: {
    name: string;
    placeholder: string;
    label: string;
  }[] = [
    {
      name: 'welcome',
      placeholder: 'Greeting',
      label: 'a greeting when the customer answers',
    },
    {
      name: 'hold',
      placeholder: 'On Hold Music',
      label: 'on hold music',
    },
    {
      name: 'no_agent_available',
      placeholder: 'Abandoned-call message',
      label: 'if nobody is free to take an answered call (say who called and give a number)',
    },
  ];

  return (
    <CommonGreetingNotification
      {...{ mediaOptionsGreetingNotifications, optionsData }}
      customClass={customClass}
    />
  );
};

export default GreetingNotification;
