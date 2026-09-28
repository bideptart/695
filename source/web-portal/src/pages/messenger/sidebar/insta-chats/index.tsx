import { getOmniChats } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import Loader from '@/components/custom/loader';
import CustomAvatar from '@/components/custom/custom-avatar';
import { useNavigate, useLocation } from 'react-router-dom';
import moment from 'moment';
import { useSocketEvents } from '@/hooks/use-socket-events';
import NotFound from '@/assets/images/not-found-img.svg';

// { setSelectedChat }: { setSelectedChat: any } use this as props if needed
import { getOmniConversationUnreadCount, markOmniChatRead } from '../../omni-permissions';

const InstaChats = ({
  setSelectedChat,
  selectedChat,
  selectedChannelType,
  isCompactLayout = false,
}: {
  setSelectedChat: any;
  selectedChat: any;
  selectedChannelType?: any;
  isCompactLayout?: boolean;
}) => {
  const [searchKey, setSearchKey] = useState('');
  const { omniChannelData, unreadOmniCount, markReadOmniChat } = useSocketEvents();
  const location = useLocation();
  const chatID = location?.search?.split('&')?.[1]?.split('=')?.[1] || '';
  const navigate = useNavigate();

  const {
    data: omniInstagramData = [],
    isLoading: isOmniInstagramDataPending,
    refetch: omniInstagramRefetch,
  } = useQuery({
    queryKey: [`getWhatsappChats-insta`, { did_number: selectedChannelType?.omni_number || '' }],
    queryFn: ({ queryKey }) => getOmniChats(queryKey[1]),
    select: (data) => data?.data?.data?.result || [],
  });

  const filteredChats =
    (omniInstagramData &&
      omniInstagramData?.filter(
        (item: any) =>
          (item?.toName || '').toLowerCase().includes(searchKey?.toLowerCase()) ||
          (item?.to || '').toLowerCase().includes(searchKey?.toLowerCase()),
      )) ||
    [];

  useEffect(() => {
    if (isOmniInstagramDataPending || !filteredChats?.length) return;

    const matchedChat = filteredChats.find((item: any) => item?.chatId === chatID);
    if (matchedChat) {
      if (selectedChat?.chatId !== matchedChat.chatId) {
        markOmniChatRead(matchedChat, markReadOmniChat);
        setSelectedChat(matchedChat);
      }
      return;
    }

    if (!selectedChat && !isCompactLayout) {
      const firstChat = filteredChats[0];
      markOmniChatRead(firstChat, markReadOmniChat);
      setSelectedChat(firstChat);
      navigate(`${location.pathname}?chatType=instagram&chatId=${firstChat?.chatId}`, {
        replace: true,
      });
    }
  }, [
    chatID,
    filteredChats,
    isCompactLayout,
    isOmniInstagramDataPending,
    location.pathname,
    navigate,
    selectedChat?.chatId,
    setSelectedChat,
  ]);

  useEffect(() => {
    if (
      omniInstagramData?.length > 0 &&
      omniChannelData?.omni_details &&
      omniChannelData?.omni_details?.channel_category === 'instagram'
    ) {
      omniInstagramRefetch();
    }
  }, [omniChannelData, chatID]);

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden">
      <div className="p-2">
        <Input
          className="w-full hover:border-gray-300 focus:border-gray-300"
          placeholder="Search..."
          value={searchKey}
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith(' ')) return;
            setSearchKey(value);
          }}
        />
      </div>
      <div className="flex flex-col w-full flex-1 min-h-0 overflow-auto">
        <ul role="list" className="divide-y divide-gray-200 overflow-auto h-full">
          {isOmniInstagramDataPending ? (
            <div className="flex justify-center mt-2">
              <Loader variant="blue" />
            </div>
          ) : filteredChats?.length > 0 ? (
            filteredChats?.map((item: any) => (
              <li
                className={`flex  hover:bg-gray cursor-pointer ${selectedChat?.chatId === item.chatId ? 'bg-gray-100' : ''} `}
                onClick={() => {
                  if (item) {
                    markOmniChatRead(item, markReadOmniChat);
                  }
                  setSelectedChat(item);
                  navigate(`${location.pathname}?chatType=instagram&chatId=${item?.chatId}`);
                }}
              >
                <div className="flex items-center w-full px-3 h-16 gap-2">
                  <div className="relative">
                    <CustomAvatar name={item?.toName || 'Unknown Contact'} showPresence={false} />
                  </div>
                  <div
                    className={`flex flex-col justify-between text-sm w-[calc(100%_-_3rem)] gap-1`}
                  >
                    <div className="flex justify-between gap-2">
                      <div className="flex items-center gap-1 w-[calc(100%_-_7rem)]">
                        <p className=" text-gray-900 truncate font-medium">
                          {item?.toName || item?.to || 'Unknown Contact'}
                        </p>
                      </div>
                      <p className="text-gray-800 text-end  whitespace-nowrap text-xs">
                        {item?.metaData?.timestamp
                          ? moment(item?.metaData?.timestamp).fromNow()
                          : ''}
                      </p>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <p className="text-gray-800 whitespace-nowrap text-xs truncate">
                        {item?.metaData?.lastMessage || ''}
                      </p>
                      {(() => {
                        const unreadSenderCount = getOmniConversationUnreadCount(
                          item,
                          unreadOmniCount,
                          'instagram',
                        );
                        if (!unreadSenderCount) return null;
                        return (
                          <span className="bg-primary min-w-5 h-5 px-1 rounded-full flex items-center justify-center text-white text-[11px] shrink-0 font-medium">
                            {unreadSenderCount > 99 ? '99+' : unreadSenderCount}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              </li>
            ))
          ) : (
            <div className="flex items-center justify-center w-full h-full">
              <div className="flex flex-col justify-center items-center gap-1 py-5 h-full w-full mx-auto">
                <img src={NotFound} alt="BusyImage" className="min-w-28 w-28" />
                <p className="text-md font-medium text-gray-900 text-sm">No conversations yet</p>
                <p className="text-md  text-gray-700 text-sm">
                  Please add a user first to begin chatting.
                </p>
              </div>
            </div>
          )}
        </ul>
      </div>
    </div>
  );
};

export default InstaChats;
