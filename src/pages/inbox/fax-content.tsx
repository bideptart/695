import AlertConfirm from '@/components/custom/alert-confirm';
import NumberWithFlag from '@/components/custom/number-with-flag';
import CustomAvatar from '@/components/custom/custom-avatar';
import { useSearchParamManager } from '@/hooks/use-search-params';
import {
  FAX_ALREADY_SENT_TEXT,
  FAX_NO_ANSWER_TEXT,
  FAX_SENT_TEXT,
  newFaxIdempotencyKey,
  wasFaxAlreadySent,
} from '@/lib/fax-idempotency';
import {
  FAX_FILTERS,
  canSendFaxAgain,
  emptyFaxFilterText,
  faxCostText,
  faxListBody,
  faxPagesText,
  faxUnreadOf,
  sendAgainBody,
  sendAgainPages,
  sendAgainQuestion,
  type FaxFilter,
} from '@/lib/fax-thread';
import {
  composerAllowance,
  faxSentAllowanceText,
  readFaxUsage,
  sendAllowanceOf,
  usageAfterSend,
  type FaxUsage,
} from '@/lib/fax-billing';
import { cn, formatChatDate, handleAlert } from '@/lib/utils';
import { getFaxList, getFaxUsage, sendFax } from '@/services/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ExternalLink,
  FilePlus2,
  FileText,
  Loader2,
  MessageSquareOff,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import moment from 'moment';
import { useEffect, useMemo, useRef, useState } from 'react';

const getOtherFaxNumber = (faxMessageId: string, selectedDID?: string) => {
  const [from = '', to = ''] = String(faxMessageId || '').split('_');
  const normalizedDid = String(selectedDID || '').replace(/\+/g, '');
  return from.replace(/\+/g, '') === normalizedDid ? to : from;
};

const formatStatus = (status?: string) =>
  String(status || 'pending')
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const getStatusTagClassName = (status?: string) => {
  const normalizedStatus = String(status || '').toLowerCase();
  /* 'received' is how an inbound fax ends well. Without it a fax that arrived
     in full was coloured as if it were still pending. */
  if (
    ['success', 'completed', 'delivered', 'received'].some((value) => normalizedStatus.includes(value))
  ) {
    return 'mcm-tag pos';
  }
  if (['failed', 'error'].some((value) => normalizedStatus.includes(value))) {
    return 'mcm-tag neg';
  }
  return 'mcm-tag warn';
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
  const queryClient = useQueryClient();

  /* Which faxes of the conversation are shown. The choice is remembered with
     the conversation it was made in, so opening another one starts from All
     at once - resetting it in an effect would first ask for the new
     conversation with the old filter. */
  const [view, setView] = useState<{ conversation: string; filter: FaxFilter }>({
    conversation: faxMessageId,
    filter: 'all',
  });
  const filter: FaxFilter = view.conversation === faxMessageId ? view.filter : 'all';

  /* A new filter is a new request from page 1; a filtered one carries `peek`
     so that looking at part of a conversation does not mark it read. */
  const faxPayload = useMemo(() => faxListBody(faxMessageId, filter), [faxMessageId, filter]);

  const {
    data: faxMessages = [],
    isLoading,
    isFetching,
    refetch,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ['faxList', faxPayload],
    queryFn: () => getFaxList(faxPayload),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: Boolean(faxMessageId),
  });

  /* Reading the whole conversation is what clears its unread count, on the
     server. The list of conversations only finds that out by asking again, so
     it is asked again after every such read - which is also what takes the
     badge off the row and the total off the Fax tab. */
  useEffect(() => {
    if (!dataUpdatedAt || filter !== 'all') return;
    queryClient.invalidateQueries({ queryKey: ['faxToNumberList'], exact: false });
  }, [dataUpdatedAt, filter, queryClient]);

  /* The list says this conversation, the one on screen, has unread faxes: one
     arrived while it was open, or the answer on screen is a few seconds old.
     Read it again so the fax appears and its count clears. Keyed on the count,
     so it runs once per change and cannot chase its own tail if the count
     stays up - as it does, by design, while a filter is on. */
  const unreadHere = selectedChat?.faxMessageId === faxMessageId ? faxUnreadOf(selectedChat) : 0;
  useEffect(() => {
    if (!faxMessageId || unreadHere <= 0) return;
    /* Joins the request already under way when the conversation has only just
       been opened, rather than asking twice. */
    refetch({ cancelRefetch: false });
  }, [faxMessageId, filter, refetch, unreadHere]);

  /* "Send again" on a failed fax. The key is made when the question is asked
     and kept until it is answered, so pressing the button twice, or again
     after the connection dropped, is still one fax. */
  const [resend, setResend] = useState<{ fax: any; key: string } | null>(null);
  const resendingRef = useRef(false);
  const { mutateAsync: sendFaxAgain, isPending: isSendingAgain } = useMutation({
    mutationFn: sendFax,
  });

  /* Where this fax's line stands against its monthly pages, so the question
     can say whether sending again costs anything. The same answer the
     composer reads; when it cannot be had the question is the plain one. */
  const { data: faxUsage } = useQuery({
    queryKey: ['faxUsage'],
    queryFn: async () => readFaxUsage(await getFaxUsage({})),
    retry: false,
    staleTime: 30_000,
  });
  const resendForecast = resend
    ? composerAllowance({
        usage: faxUsage,
        didNumber: resend.fax?.from,
        pages: sendAgainPages(resend.fax),
        maxPagesPerFax: null,
      }).faxText
    : null;

  const confirmSendAgain = async () => {
    if (!resend || resendingRef.current) return;
    resendingRef.current = true;
    try {
      const response = await sendFaxAgain(sendAgainBody(resend.fax, resend.key));
      queryClient.invalidateQueries({ queryKey: ['faxList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['faxToNumberList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['getUsersDetails'], exact: false });
      /* What the send did to the line's pages is in its answer. */
      const sent = wasFaxAlreadySent(response) ? null : sendAllowanceOf(response);
      if (sent) {
        queryClient.setQueryData<FaxUsage | null>(['faxUsage'], (held) => usageAfterSend(held, resend.fax?.from, sent));
      }
      queryClient.invalidateQueries({ queryKey: ['faxUsage'] });
      handleAlert({
        type: 'success',
        text: wasFaxAlreadySent(response)
          ? FAX_ALREADY_SENT_TEXT
          : faxSentAllowanceText(sent) ?? FAX_SENT_TEXT,
      });
      setResend(null);
    } catch (error: any) {
      /* The question stays up, with its key, so the next press is a retry of
         this fax and not another one. */
      handleAlert({
        type: 'error',
        text: error?.response
          ? error.response?.data?.error?.message || 'Failed to send fax'
          : FAX_NO_ANSWER_TEXT,
      });
    } finally {
      resendingRef.current = false;
    }
  };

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
      <div className="mcm-col mcm-col-stage h-full w-full">
        <div className="mcm-empty">
          <MessageSquareOff className="mcm-empty-ic" />
          <div className="mcm-empty-title">No fax selected</div>
          <p>Pick a fax conversation from the list, or send a new fax.</p>
        </div>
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
    <div className="mcm-col mcm-col-stage relative h-full w-full">
      <div className="mcm-thread-head">
        {onBackToList ? (
          <button
            type="button"
            className={cn('mcm-iconbtn', isCompactLayout ? 'xl:hidden' : 'hidden')}
            onClick={onBackToList}
            aria-label="Back to fax conversations"
          >
            <ArrowLeft className="h-[18px] w-[18px]" />
          </button>
        ) : null}
        <span className="shrink-0">
          <CustomAvatar name={name} type="contact" size="38" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="mcm-thread-name">{name}</div>
          <div className="mcm-thread-num">
            <NumberWithFlag number={otherNumber} className="mcm-num truncate" />
            {/* The wrappers carry the show/hide rule. On the element itself it does
            nothing: `.mcm-inbox .mcm-chip` and `.mcm-inbox .mcm-tag` set their own
            `display`, which outranks Tailwind's `hidden`, so both were showing at
            every width - and on a phone the "From" chip left no room for the
            number of the person the thread is with. */}
            <span className="hidden sm:inline-flex">
              <span className="mcm-tag neu">FAX</span>
            </span>
          </div>
        </div>
        <span className="hidden lg:inline-flex">
          <span className="mcm-chip">
            <span className="mcm-eyebrow">From</span>
            <span className="mcm-num max-w-40 truncate">{selectedDID?.value || 'NA'}</span>
          </span>
        </span>
        <button
          type="button"
          onClick={() => refetch()}
          className="mcm-iconbtn"
          aria-label="Refresh fax history"
          title="Refresh fax history"
        >
          {isFetching ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-[17px] w-[17px]" />
          )}
        </button>
      </div>

      {/* A row of its own, not part of the header: on a phone the header has
          room for the other party's number and nothing else. */}
      <div className="mcm-thread-filter">
        <div className="mcm-seg" role="group" aria-label="Show faxes">
          {FAX_FILTERS.map((choice) => (
            <button
              key={choice.value}
              type="button"
              data-state={filter === choice.value ? 'active' : 'inactive'}
              aria-pressed={filter === choice.value}
              onClick={() => setView({ conversation: faxMessageId, filter: choice.value })}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="mcm-thread justify-end gap-3">
          {[0, 1, 2].map((row) => (
            <div key={row} className={cn('flex w-full', row % 2 ? 'justify-end' : 'justify-start')}>
              <div
                className="mcm-skel h-20"
                style={{ width: `${44 + row * 7}%`, borderRadius: '13px' }}
              />
            </div>
          ))}
        </div>
      ) : faxMessages.length ? (
        <div className="mcm-thread mcm-scroll">
          {Object.entries(groupedFaxMessages).map(([dateKey, messages]) => (
            <div key={dateKey} className="flex flex-col">
              <div className="my-3 flex justify-center">
                <span className="mcm-daychip">{formatChatDate(messages[0]?.createdAt)}</span>
              </div>
              {messages.map((fax: any) => {
                const isOutbound = fax?.direction === 'outbound';
                const mediaUrl = getFaxMediaUrl(fax);
                const failureReason = formatStatus(fax?.failureReason);
                /* The settled bill when the server has one: what the carrier
                   counted, and what that came to (lib/fax-thread.ts). */
                const costText = faxCostText(fax);

                return (
                  <div
                    key={fax?._id || fax?.faxId}
                    className={cn(
                      'mb-2.5 flex w-full flex-col',
                      isOutbound ? 'items-end' : 'items-start',
                    )}
                  >
                    <div
                      className={cn('mcm-bub is-tail', isOutbound ? 'mcm-bub-out' : 'mcm-bub-in')}
                      style={{ minWidth: '15rem' }}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-[9px]"
                          style={{
                            background: isOutbound
                              ? 'rgba(255,255,255,0.18)'
                              : 'var(--mcm-surface-3)',
                            color: isOutbound ? '#fff' : 'var(--mcm-accent-ink)',
                          }}
                        >
                          <FileText className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold">
                            {fax?.fileName || 'Fax document.pdf'}
                          </p>
                          <p
                            className="text-[10.5px]"
                            style={{
                              color: isOutbound ? 'rgba(255,255,255,0.75)' : 'var(--mcm-ink-4)',
                            }}
                          >
                            {faxPagesText(fax)}
                          </p>
                        </div>
                        {mediaUrl ? (
                          <a
                            href={mediaUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px]"
                            style={{ color: 'inherit' }}
                            aria-label="Open fax PDF"
                            title="Open PDF"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        ) : null}
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-2 pt-2"
                        style={{
                          borderTop: `1px solid ${
                            isOutbound ? 'rgba(255,255,255,0.22)' : 'var(--mcm-line)'
                          }`,
                        }}
                      >
                        <span className={getStatusTagClassName(fax?.status)}>
                          {formatStatus(fax?.status)}
                        </span>
                        {costText ? (
                          <span
                            className="mcm-num text-[10.5px]"
                            style={{
                              color: isOutbound ? 'rgba(255,255,255,0.8)' : 'var(--mcm-ink-4)',
                            }}
                          >
                            {costText}
                          </span>
                        ) : null}
                      </div>
                      {fax?.failureReason ? (
                        <p
                          className="text-[11px]"
                          style={{ color: isOutbound ? '#ffe0e0' : 'var(--mcm-crit)' }}
                        >
                          Reason: {failureReason}
                        </p>
                      ) : null}
                      {canSendFaxAgain(fax) ? (
                        <button
                          type="button"
                          className="mcm-showmore inline-flex items-center gap-1"
                          onClick={() => setResend({ fax, key: newFaxIdempotencyKey() })}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Send again
                        </button>
                      ) : null}
                    </div>
                    <span
                      className="mcm-num mt-1 px-1 text-[10px]"
                      style={{ color: 'var(--mcm-ink-4)' }}
                    >
                      {moment(fax?.createdAt).format('HH:mm')}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      ) : (
        <div className="mcm-empty">
          <MessageSquareOff className="mcm-empty-ic" />
          <div className="mcm-empty-title">
            {filter === 'all' ? 'No fax messages found' : 'Nothing to show'}
          </div>
          <p>{emptyFaxFilterText(filter)}</p>
        </div>
      )}
      {onSendNewFax ? (
        <button
          type="button"
          onClick={() => onSendNewFax(String(otherNumber || ''))}
          className="mcm-btn primary sm absolute right-4 bottom-4 z-10"
          style={{ boxShadow: 'var(--mcm-shadow-lg)' }}
          title="Send new fax"
        >
          <FilePlus2 className="h-4 w-4" />
          <span>New fax</span>
        </button>
      ) : null}
      {resend ? (
        <AlertConfirm
          open
          setOpen={(open) => {
            if (!open) setResend(null);
          }}
          onConfirm={confirmSendAgain}
          apiLoading={isSendingAgain}
          headerText="Send again"
          confirmBtnText="Send fax"
          descriptionTextComp={<div className="text-md">{sendAgainQuestion(resend.fax, resendForecast)}</div>}
        />
      ) : null}
    </div>
  );
};

export default FaxContent;
