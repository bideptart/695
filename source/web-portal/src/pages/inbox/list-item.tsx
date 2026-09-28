import { SMSIncoming, SMSOutgoing } from '@/assets/icons';
import NotFound from '@/assets/images/not-found-img.svg';
import CustomAvatar from '@/components/custom/custom-avatar';
import Loader from '@/components/custom/loader';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { useSearchParamManager } from '@/hooks/use-search-params';
import { cn, formatTime } from '@/lib/utils';
import { faxToNumberList, smsListViaDID } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { FileDown, FileUp } from 'lucide-react';
import { useEffect, useMemo } from 'react';

const normalizeDidNumber = (number?: string) => {
  if (!number) return number;
  return number.includes('+') ? number : `+${number}`;
};

const ListItem = ({
  tabType = 'messages',
  selectedDID = {},
  setSelectedChat = () => null,
  getNameFromNumber = () => null,
  selectedChat,
  search = '',
  setSmsNumber = '',
  setShowSendSMSModal = '',
  isCompactLayout = false,
}: {
  tabType: string;
  selectedDID?: any;
  setSelectedChat?: any;
  getNameFromNumber?: any;
  selectedChat?: any;
  search?: string;
  setSmsNumber?: any;
  setShowSendSMSModal?: any;
  isCompactLayout?: boolean;
}) => {
  const { setParam, getAllParams } = useSearchParamManager();
  const { formState, chatId, faxMessageId } = getAllParams();
  const normalizedDid = normalizeDidNumber(selectedDID?.value);
  const isFaxTab = tabType === 'fax';

  const { data: chatListing = [], isLoading: isSmsLoading } = useQuery({
    queryKey: [
      'smsListViaDID',
      {
        did_number: normalizedDid,
        search,
        page: 1,
        limit: 25,
      },
    ],
    queryFn: ({ queryKey }) => smsListViaDID(queryKey[1]),
    select: (data) => data?.data?.data?.result || [],
    enabled: Boolean(selectedDID?.value && !isFaxTab),
  });

  const { data: faxListing = [], isLoading: isFaxLoading } = useQuery({
    queryKey: [
      'faxToNumberList',
      {
        fromVirtualNumber: normalizedDid,
        page: 1,
        limit: 25,
      },
    ],
    queryFn: ({ queryKey }) => faxToNumberList(queryKey[1]),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: Boolean(selectedDID?.value && isFaxTab),
  });

  const faxListingFiltered = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    if (!normalizedSearch) return faxListing;

    return faxListing.filter((fax: any) => {
      const otherNumber =
        normalizedDid?.replace(/\+/g, '') === fax?.from?.replace(/\+/g, '') ? fax?.to : fax?.from;
      const name = getNameFromNumber(otherNumber?.replaceAll(' ', ''));
      return [otherNumber, name, fax?.metaData?.lastMessage]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedSearch));
    });
  }, [faxListing, getNameFromNumber, normalizedDid, search]);

  const activeListing = isFaxTab ? faxListing : chatListing;
  const activeConversationId = isFaxTab ? faxMessageId : chatId;

  useEffect(() => {
    if (!selectedDID?.value || formState === 'contact' || !activeConversationId) return;

    const existingChat = activeListing.find((item: any) =>
      isFaxTab
        ? item?.faxMessageId === activeConversationId
        : item?.chatId === activeConversationId,
    );

    if (existingChat) setSelectedChat(existingChat);
  }, [
    activeConversationId,
    activeListing,
    formState,
    isFaxTab,
    selectedDID?.value,
    setSelectedChat,
  ]);

  useEffect(() => {
    if (
      formState === 'contact' ||
      isCompactLayout ||
      activeConversationId ||
      !activeListing.length
    ) {
      return;
    }

    const firstConversation = activeListing[0];
    setSelectedChat(firstConversation);
    if (isFaxTab) {
      setParam({ faxMessageId: firstConversation?.faxMessageId });
    } else {
      setParam({ did_number: selectedDID?.value, chatId: firstConversation?.chatId });
    }
  }, [
    activeConversationId,
    activeListing,
    formState,
    isCompactLayout,
    isFaxTab,
    selectedDID?.value,
    setSelectedChat,
  ]);

  if (!selectedDID?.value) {
    return (
      <div className="mx-auto flex h-full w-full flex-col items-center justify-center gap-1 py-5">
        <img src={NotFound} alt="No conversations" className="min-w-28 w-28" />
        <p className="text-sm font-medium text-gray-900">
          {isFaxTab ? 'No fax yet' : 'No conversations yet'}
        </p>
        <p className="text-sm text-gray-700">
          {isFaxTab ? 'Select a DID to view fax history.' : 'Start a new message to begin texting.'}
        </p>
      </div>
    );
  }

  if (isFaxTab ? isFaxLoading : isSmsLoading) {
    return (
      <div className="flex h-full items-center justify-center p-5">
        <Loader variant="blue" size="sm" />
      </div>
    );
  }

  const listing = isFaxTab ? faxListingFiltered : chatListing;

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div className="h-full divide-y divide-gray-200 overflow-auto">
        {listing.length > 0 ? (
          listing.map((conversation: any) => {
            const otherNumber =
              normalizedDid?.replace(/\+/g, '') === conversation?.from?.replace(/\+/g, '')
                ? conversation?.to
                : conversation?.from;
            const isOutgoing = isFaxTab
              ? conversation?.metaData?.direction === 'outbound'
              : normalizedDid?.replace(/\+/g, '') === conversation?.from?.replace(/\+/g, '');
            const name =
              conversation?.name ||
              conversation?.toContactName ||
              getNameFromNumber(
                otherNumber?.replaceAll(' ', '') ?? conversation?.phone?.replaceAll(' ', ''),
              );
            const isSelected = isFaxTab
              ? conversation?.faxMessageId === selectedChat?.faxMessageId
              : conversation?.chatId === selectedChat?.chatId;
            const lastStatus = conversation?.metaData?.lastMessage;

            return (
              <div
                key={conversation?._id || conversation?.faxMessageId || conversation?.chatId}
                className={cn(
                  'flex cursor-pointer hover:bg-gray-50',
                  isSelected ? 'bg-gray-100' : 'bg-white',
                )}
                onClick={() => {
                  setSelectedChat(conversation);
                  if (isFaxTab) {
                    setParam({ faxMessageId: conversation?.faxMessageId });
                    return;
                  }

                  setParam({ did_number: selectedDID?.value, chatId: conversation?.chatId });
                  if (conversation?.phone && !conversation?.chatId) {
                    setSmsNumber(conversation?.phone?.replaceAll(' ', ''));
                    setShowSendSMSModal(true);
                  }
                }}
              >
                <div className="flex h-16 w-full items-center gap-2 px-3">
                  <div className="relative">
                    <CustomAvatar
                      name={name?.includes('+') ? 'Unknown contact' : name}
                      image={conversation?.contactPic}
                      type="contact"
                    />
                  </div>
                  <div className="flex w-[calc(100%_-_3rem)] min-w-0 flex-col justify-between gap-1 text-sm">
                    <div className="flex justify-between gap-2">
                      <p className="truncate font-medium text-gray-900">
                        {name?.includes('+') ? <NumberWithFlag number={name} /> : name}
                      </p>
                      <p className="whitespace-nowrap text-end text-xs text-gray-800">
                        {formatTime(conversation?.metaData?.timestamp)}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={cn(
                          'truncate pr-4 text-xs capitalize',
                          isFaxTab && lastStatus === 'failed' ? 'text-red-500' : 'text-gray-800',
                        )}
                      >
                        {isFaxTab
                          ? lastStatus || 'Fax'
                          : (conversation?.metaData?.lastMessage ??
                            conversation?.phone?.replaceAll(' ', ''))}
                      </p>
                      <div className="flex items-center justify-end gap-0.5 text-gray-500">
                        {isFaxTab ? (
                          isOutgoing ? (
                            <FileUp className="h-4 w-4" />
                          ) : (
                            <FileDown className="h-4 w-4" />
                          )
                        ) : isOutgoing ? (
                          <SMSOutgoing />
                        ) : (
                          <SMSIncoming />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="mx-auto flex h-full w-full flex-col items-center justify-center gap-1 py-5">
            <img src={NotFound} alt="No conversations" className="min-w-28 w-28" />
            <p className="text-sm font-medium text-gray-900">
              {isFaxTab ? 'No fax yet' : 'No conversations yet'}
            </p>
            <p className="text-sm text-gray-700">
              {isFaxTab
                ? search
                  ? 'No fax conversations match your search.'
                  : 'Send a fax to see it appear here.'
                : 'Start a new message to begin texting.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ListItem;
