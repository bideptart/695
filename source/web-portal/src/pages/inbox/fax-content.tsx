import NotFound from '@/assets/images/not-found-img.svg';
import CustomAvatar from '@/components/custom/custom-avatar';
import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { useSearchParamManager } from '@/hooks/use-search-params';
import { cn, formatChatDate } from '@/lib/utils';
import { getFaxList } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, FilePlus2, FileText, Loader2, RefreshCw } from 'lucide-react';
import moment from 'moment';
import { useEffect, useMemo, useRef } from 'react';

const getOtherFaxNumber = (faxMessageId: string, selectedDID?: string) => {
  const [from = '', to = ''] = String(faxMessageId || '').split('_');
  const normalizedDid = String(selectedDID || '').replace(/\+/g, '');
  return from.replace(/\+/g, '') === normalizedDid ? to : from;
};

const formatStatus = (status?: string) =>
  String(status || 'pending')
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const getStatusClassName = (status?: string) => {
  const normalizedStatus = String(status || '').toLowerCase();
  if (['success', 'completed', 'delivered'].some((value) => normalizedStatus.includes(value))) {
    return 'bg-green-50 text-green-700';
  }
  if (['failed', 'error'].some((value) => normalizedStatus.includes(value))) {
    return 'bg-red-50 text-red-600';
  }
  return 'bg-amber-50 text-amber-700';
};

const getFaxMediaUrl = (fax: any) =>
  fax?.storedMediaUrl || fax?.mediaUrl || fax?.originalMediaUrl || fax?.previewUrl || '';

interface FaxContentProps {
  selectedDID: any;
  selectedChat: any;
  getNameFromNumber?: (number?: string) => string;
  onBackToList?: () => void;
  onSendNewFax?: (number: string) => void;
  isCompactLayout?: boolean;
}

const FaxContent = ({
  selectedDID,
  selectedChat,
  getNameFromNumber = () => '',
  onBackToList,
  onSendNewFax,
  isCompactLayout = false,
}: FaxContentProps) => {
  const { getAllParams } = useSearchParamManager();
  const { faxMessageId = '' } = getAllParams();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const faxPayload = useMemo(
    () => ({
      search: '',
      page: 1,
      limit: 25,
      filters: { faxMessageId },
    }),
    [faxMessageId],
  );

  const {
    data: faxMessages = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['faxList', faxPayload],
    queryFn: () => getFaxList(faxPayload),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: Boolean(faxMessageId),
  });

  const groupedFaxMessages = useMemo(() => {
    const sortedMessages = [...faxMessages].sort(
      (first: any, second: any) =>
        new Date(first?.createdAt || 0).getTime() - new Date(second?.createdAt || 0).getTime(),
    );

    return sortedMessages.reduce((groups: Record<string, any[]>, fax: any) => {
      const dateKey = moment(fax?.createdAt).format('YYYY-MM-DD');
      groups[dateKey] = [...(groups[dateKey] || []), fax];
      return groups;
    }, {});
  }, [faxMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [faxMessages]);

  if (!faxMessageId) {
    return (
      <div className="mx-auto flex h-full w-full flex-col items-center justify-center gap-1 py-5">
        <img src={NotFound} alt="No fax selected" className="min-w-36 w-36" />
        <p className="text-md font-medium text-gray-900">No FAX yet</p>
        <p className="px-4 text-center text-md text-gray-700">
          Select a fax conversation or send a new fax.
        </p>
      </div>
    );
  }

  const otherNumber =
    selectedChat?.faxMessageId === faxMessageId
      ? selectedDID?.value?.replace(/\+/g, '') === selectedChat?.from?.replace(/\+/g, '')
        ? selectedChat?.to
        : selectedChat?.from
      : getOtherFaxNumber(faxMessageId, selectedDID?.value);
  const resolvedName = getNameFromNumber(otherNumber?.replaceAll(' ', ''));
  const name = !resolvedName || resolvedName.includes('+') ? 'Unknown contact' : resolvedName;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-gray-50">
      <div className="w-full border-b border-gray-200 bg-white px-3 py-3 sm:px-4">
        <div className="flex items-start justify-between gap-3 sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {onBackToList ? (
              <button
                type="button"
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-700 hover:bg-gray-200',
                  isCompactLayout ? 'xl:hidden' : 'hidden',
                )}
                onClick={onBackToList}
                aria-label="Back to fax conversations"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : null}
            <div className="relative shrink-0">
              <CustomAvatar name={name} type="contact" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-gray-900 sm:text-base">{name}</p>
              <p className="truncate text-xs text-gray-800 sm:text-sm">{otherNumber}</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center sm:gap-3">
            <div className="flex flex-col items-end text-right sm:items-start sm:text-left">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Via DID
              </p>
              <p className="max-w-36 truncate text-xs text-gray-700 sm:max-w-48 sm:text-sm">
                {selectedDID?.value || 'NA'}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => refetch()}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white"
              aria-label="Refresh fax history"
            >
              {isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader variant="blue" />
        </div>
      ) : faxMessages.length ? (
        <div className="flex flex-1 flex-col gap-2 overflow-auto p-3 sm:p-4">
          {Object.entries(groupedFaxMessages).map(([dateKey, messages]) => (
            <div key={dateKey}>
              <div className="my-4 flex items-center justify-center">
                <p className="rounded-full bg-gray-200 px-4 py-1 text-xs text-gray-700 sm:text-sm">
                  {formatChatDate(messages[0]?.createdAt)}
                </p>
              </div>
              {messages.map((fax: any) => {
                const isOutbound = fax?.direction === 'outbound';
                const mediaUrl = getFaxMediaUrl(fax);
                const pageCount = Number(fax?.pageCount || 0);
                const failureReason = formatStatus(fax?.failureReason);

                return (
                  <div
                    key={fax?._id || fax?.faxId}
                    className={cn(
                      'flex py-2',
                      isOutbound ? 'flex-col items-end' : 'items-start gap-3',
                    )}
                  >
                    {!isOutbound ? (
                      <div className="shrink-0">
                        <CustomAvatar name={name} type="contact" />
                      </div>
                    ) : null}
                    <div
                      className={cn(
                        'flex w-full min-w-0 flex-col',
                        isOutbound ? 'items-end' : 'items-start',
                      )}
                    >
                      <small className="mb-1 text-xs text-gray-900">
                        {moment(fax?.createdAt).format('hh:mm A')}
                      </small>
                      <div
                        className={cn(
                          'w-fit max-w-[88%] rounded-lg px-3 py-3 text-sm sm:max-w-[72%] xl:max-w-[55%]',
                          isOutbound
                            ? 'rounded-tr-sm bg-ucass-primary-200 text-black'
                            : 'rounded-tl-sm border border-gray-300 bg-white text-gray-800',
                        )}
                      >
                        <div className="flex min-w-56 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/70 text-primary">
                            <FileText className="h-5 w-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">
                              {fax?.fileName || 'Fax document.pdf'}
                            </p>
                            <p className="text-xs text-gray-600">
                              {pageCount > 0
                                ? `${pageCount} page${pageCount === 1 ? '' : 's'}`
                                : 'PDF document'}
                            </p>
                          </div>
                          {mediaUrl ? (
                            <a
                              href={mediaUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-primary hover:bg-white/70"
                              aria-label="Open fax PDF"
                              title="Open PDF"
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          ) : null}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/10 pt-2">
                          <span
                            className={cn(
                              'rounded-full px-2 py-1 text-[11px] font-medium',
                              getStatusClassName(fax?.status),
                            )}
                          >
                            {formatStatus(fax?.status)}
                          </span>
                          {fax?.faxCost !== null && fax?.faxCost !== undefined ? (
                            <span className="text-xs text-gray-600">Cost: ${fax.faxCost}</span>
                          ) : null}
                        </div>
                        {fax?.failureReason ? (
                          <p className="mt-2 text-xs text-red-600">Reason: {failureReason}</p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      ) : (
        <div className="mx-auto flex h-full w-full flex-col items-center justify-center gap-1 py-5">
          <img src={NotFound} alt="No fax messages" className="min-w-36 w-36" />
          <p className="text-md font-medium text-gray-900">No fax messages found</p>
          <p className="px-4 text-center text-sm text-gray-700">
            This fax conversation does not have any history yet.
          </p>
        </div>
      )}
      {onSendNewFax ? (
        <Button
          type="button"
          onClick={() => onSendNewFax(String(otherNumber || ''))}
          className="absolute bottom-4 right-4 z-10 flex h-10 cursor-pointer items-center gap-2 rounded-lg px-3 shadow-lg"
          title="Send new fax"
        >
          <FilePlus2 className="h-4 w-4" />
          <span>New Fax</span>
        </Button>
      ) : null}
    </div>
  );
};

export default FaxContent;
