import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PageSidebarLayout from '@/layout/page-sidebar-layout';
import ListItem from './list-item';
import CustomSelect from '@/components/custom/custom-select';
import {
  getDLCStatus,
  getFaxAssignedDidNumbers,
  getSMSList,
  mediaUploadUrl,
  sendSms,
  userSMSInfo,
} from '@/services/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParamManager } from '@/hooks/use-search-params';
import { AddCircle, EmojiICon, PlainLine, Refresh, SearchLine, Send } from '@/assets/icons';
import NotFound from '@/assets/images/not-found-img.svg';

import {
  CHAT_MAX_LENGTH,
  cn,
  formatChatDate,
  formatPhoneNumber,
  checkPhoneNumberCountry,
  getEnv,
  handleAlert,
  getSmsAlert,
  SESSION_NAME,
} from '@/lib/utils';
import moment from 'moment';
import Loader from '@/components/custom/loader';
import { useUser } from '@/hooks/use-user';
import { count } from 'sms-length';
import { useSmsRateCredits } from '@/hooks/use-sms-rate-credits';
import EmojiPicker from 'emoji-picker-react';
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill';

polyfillCountryFlagEmojis();
import useClickOutside from '@/hooks/use-click-outside';
import CustomAvatar from '@/components/custom/custom-avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import SendSMSModal from './send-sms-modal';
import SendFaxModal from './send-fax-modal';
import FaxContent from './fax-content';
import {
  ArrowLeft,
  CheckCheckIcon,
  CheckIcon,
  DownloadIcon,
  Expand,
  FileAudio2,
  FileText,
  FileVideo2,
  Loader2,
  Paperclip,
  Pause,
  Play,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useFetchContact } from '@/hooks/common';
import SideDrawer from '@/components/custom/side-drawer';
import Flag from '@/components/flag';
import { useCompanyFeatures } from '@/hooks/rbac';
import DLCVerificationPopup from '@/components/custom/dlc-verification-popup';
import countryList from '@/lib/countries.json';
import AlertConfirm from '@/components/custom/alert-confirm';
import { Input } from '@/components/ui/input';
import useDebounce from '@/hooks/use-debounce';
import { useMediaBlob } from '@/pages/messenger/chat/message-item/use-media-blob';
import { useAuthenticatedMediaUrl } from '@/hooks/use-authenticated-media';

const messageStatus = function (key: string = '') {
  const status = {
    Delivered: (
      <div className="flex items-end gap-1">
        <CheckCheckIcon width={12} height={12} className="text-primary" />
        <div className="text-[10px] text-primary flex">Delivered</div>
      </div>
    ),

    Success: (
      <div className="flex items-end gap-1">
        <CheckCheckIcon width={12} height={12} className="text-primary" />
        <div className="text-[10px] text-primary flex">Success</div>
      </div>
    ),

    Pending: (
      <div className="flex items-end gap-1">
        <CheckIcon width={12} height={12} className="text-primary" />
        <div className="text-[10px] text-primary flex">Pending</div>
      </div>
    ),
  };

  return (
    status[key as keyof typeof status] || (
      <div className="flex items-end gap-1">
        <TriangleAlert width={12} height={12} className="text-red-400" />
        <div className="text-[10px] text-red-400 flex">{key}</div>
      </div>
    )
  );
};

const SOFT_BREAK_CHUNK_SIZE = 24;
const SMS_COUNT_LIMIT = 5;
const FAX_ASSIGNED_DID_PAYLOAD = { page: 1, limit: 200 };
const EMPTY_FAX_DID_NUMBERS: any[] = [];

const getFaxDidNumber = (item: any) =>
  String(item?.did_number || item?.phone_number || item?.number || '').trim();

const insertSoftBreaksIntoLongWords = (text: string, chunkSize = SOFT_BREAK_CHUNK_SIZE) => {
  if (!text || typeof text !== 'string') return text;
  return text.replace(/\S+/g, (token) => {
    if (token.length <= chunkSize) return token;
    let broken = '';
    for (let index = 0; index < token.length; index += chunkSize) {
      broken += token.slice(index, index + chunkSize);
      if (index + chunkSize < token.length) broken += '\u200B';
    }
    return broken;
  });
};

const trimToSmsCountLimit = (value: string, maxMessages = SMS_COUNT_LIMIT) => {
  const normalizedValue = String(value || '');
  if (count(normalizedValue).messages <= maxMessages) return normalizedValue;

  let low = 0;
  let high = normalizedValue.length;
  let best = '';

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = normalizedValue.slice(0, mid);
    if (count(candidate).messages <= maxMessages) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
};

const extractFileNameFromUrl = (url: string) => {
  try {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) return '';
    const parsed = new URL(cleanUrl, window.location.origin);
    const pathname = parsed.pathname || '';
    const lastSegment = pathname.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(lastSegment);
  } catch {
    const fallback = String(url || '')
      .split('?')[0]
      .split('#')[0];
    const lastSegment = fallback.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(lastSegment);
  }
};

const getMMSFileName = (sms: any) => {
  const directName = sms?.filename || sms?.fileName || sms?.mediaName || sms?.media_name || '';
  if (directName) return directName;
  return extractFileNameFromUrl(sms?.mediaUrl || sms?.media_url || sms?.url || '');
};

const isAllowedMMSFile = (file: File | null) => {
  if (!file) return false;
  const mimeType = String(file.type || '').toLowerCase();
  if (
    mimeType.startsWith('image/') ||
    mimeType.startsWith('audio/') ||
    mimeType.startsWith('video/')
  ) {
    return true;
  }
  const lowerName = String(file.name || '').toLowerCase();
  return [
    '.gif',
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
    '.bmp',
    '.svg',
    '.mp4',
    '.mov',
    '.webm',
    '.m4v',
    '.mkv',
    '.avi',
    '.mp3',
    '.wav',
    '.m4a',
    '.aac',
    '.ogg',
    '.flac',
  ].some((ext) => lowerName.endsWith(ext));
};

const getMMSMediaUrl = (sms: any, companyUuid: string) => {
  const rawUrl = sms?.mediaUrl || sms?.media_url || sms?.url || '';
  const base = getEnv()?.VITE_API_BASE_URL || '';
  if (typeof rawUrl === 'string' && /^https?:\/\//i.test(rawUrl)) return rawUrl;
  if (typeof rawUrl === 'string' && rawUrl.startsWith('/') && base) return `${base}${rawUrl}`;
  if (typeof rawUrl === 'string' && rawUrl && !rawUrl.startsWith('/')) return rawUrl;

  const filename = getMMSFileName(sms);
  if (!filename || !companyUuid) return rawUrl || '';

  return `${base}/api/media/${companyUuid}/mms/${encodeURIComponent(filename)}`;
};

const resolveMMSMediaType = (sms: any) => {
  const directType =
    sms?.mimeType ||
    sms?.mediaMimeType ||
    sms?.media_type ||
    sms?.contentType ||
    sms?.mediaType ||
    '';
  const normalizedType = String(directType || '').toLowerCase();
  if (normalizedType.startsWith('image/')) return 'image';
  if (normalizedType.startsWith('video/')) return 'video';
  if (normalizedType.startsWith('audio/')) return 'audio';

  const urlFileName = extractFileNameFromUrl(sms?.mediaUrl || sms?.media_url || sms?.url || '');
  const filename = String(getMMSFileName(sms) || urlFileName || '').toLowerCase();
  const ext = filename.includes('.') ? filename.split('.').pop() || '' : '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return 'image';
  if (['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'].includes(ext)) return 'audio';

  const rawUrl = String(sms?.mediaUrl || sms?.media_url || sms?.url || '').toLowerCase();
  if (rawUrl.includes('image%2f') || rawUrl.includes('image/')) return 'image';
  if (rawUrl.includes('video%2f') || rawUrl.includes('video/')) return 'video';
  if (rawUrl.includes('audio%2f') || rawUrl.includes('audio/')) return 'audio';

  return 'file';
};

const MMSAttachmentPreview = ({
  sms,
  companyUuid = '',
  isMine = false,
}: {
  sms: any;
  companyUuid?: string;
  isMine?: boolean;
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);

  const fallbackMediaUrl = getMMSMediaUrl(sms, companyUuid);
  const mediaType = resolveMMSMediaType(sms);
  const serverFileName = getMMSFileName(sms);
  const fileName = serverFileName || 'Attachment';
  const isAudio = mediaType === 'audio';
  const isImage = mediaType === 'image';
  const isVideo = mediaType === 'video';
  const { data: authenticatedFallbackMediaUrl } = useAuthenticatedMediaUrl(
    fallbackMediaUrl,
    Boolean(fallbackMediaUrl),
  );

  const { data: audioUrlServer, isLoading: isLoadingAudio } = useMediaBlob({
    serverFileName,
    company_uuid: companyUuid,
    type: 'mms',
    enabled: Boolean(isAudio && serverFileName && companyUuid),
  });
  const { data: imageUrlServer, isLoading: isLoadingImage } = useMediaBlob({
    serverFileName,
    company_uuid: companyUuid,
    type: 'mms',
    enabled: Boolean(isImage && serverFileName && companyUuid),
  });
  const { data: videoUrlServer, isLoading: isLoadingVideo } = useMediaBlob({
    serverFileName,
    company_uuid: companyUuid,
    type: 'mms',
    enabled: Boolean(isVideo && serverFileName && companyUuid),
  });

  const audioUrl = audioUrlServer || authenticatedFallbackMediaUrl;
  const imageUrl = imageUrlServer || authenticatedFallbackMediaUrl;
  const videoUrl = videoUrlServer || authenticatedFallbackMediaUrl;

  const resolvedMediaUrl = isAudio
    ? audioUrl
    : isImage
      ? imageUrl
      : isVideo
        ? videoUrl
        : authenticatedFallbackMediaUrl;

  if (!resolvedMediaUrl) return null;

  const openPreview = () => {
    window.open(resolvedMediaUrl, '_blank', 'noopener,noreferrer');
  };

  const downloadFile = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const accessToken = localStorage.getItem(SESSION_NAME) || '';
      const response = await fetch(resolvedMediaUrl, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const link = document.createElement('a');
      link.href = window.URL.createObjectURL(blob);
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      window.URL.revokeObjectURL(link.href);
      link.remove();
    } catch (error) {
      console.error('Failed to download MMS media:', error);
    } finally {
      setIsDownloading(false);
    }
  };

  const togglePlay = () => {
    if (!audioRef.current || !audioUrl || isLoadingAudio) return;
    if (isPlaying) {
      audioRef.current.pause();
      return;
    }
    audioRef.current.play().catch(() => setIsPlaying(false));
  };

  const formatDuration = (seconds: number) => {
    if (isNaN(seconds) || !isFinite(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  if (mediaType === 'audio') {
    const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
    return (
      <div
        className={cn(
          'border-b last:border-b-0 w-full flex flex-col gap-2 px-3 py-3',
          isMine ? 'border-white/15' : 'border-gray-200',
        )}
      >
        <div className="flex items-center gap-2.5 w-full">
          <button
            type="button"
            onClick={togglePlay}
            disabled={isLoadingAudio || !audioUrl}
            className={cn(
              'min-w-9 max-h-9 max-w-9 min-h-9 rounded-full flex justify-center items-center transition-colors shrink-0 bg-primary text-white hover:opacity-90',
              isLoadingAudio || !audioUrl ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
            )}
          >
            {isLoadingAudio ? (
              <Loader2 className="animate-spin w-4 h-4" />
            ) : isPlaying ? (
              <Pause size={16} />
            ) : (
              <Play size={16} />
            )}
          </button>
          <audio
            ref={audioRef}
            src={audioUrl}
            onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
            onLoadedMetadata={() => setDuration(audioRef.current?.duration || 0)}
            onEnded={() => {
              setIsPlaying(false);
              setCurrentTime(0);
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            preload="metadata"
          />
          <div className="flex flex-col flex-1 min-w-0">
            <div className="text-sm font-medium truncate min-w-40 max-w-40">{fileName}</div>
            <div className="text-xs text-gray-500">
              {isPlaying
                ? `${formatDuration(currentTime)} / ${formatDuration(duration)}`
                : formatDuration(duration)}
            </div>
          </div>
          <button
            type="button"
            className="cursor-pointer"
            onClick={downloadFile}
            title="Download"
            disabled={isDownloading}
          >
            {isDownloading ? (
              <Loader2 className="animate-spin text-gray-500 size-4" />
            ) : (
              <DownloadIcon className="text-gray-500 size-4" />
            )}
          </button>
        </div>
        <div className="flex items-center gap-2 w-full">
          <div
            className="relative flex-1 h-1.5 rounded-full overflow-hidden"
            style={{ background: isMine ? 'rgba(255,255,255,0.60)' : '#e5e7eb' }}
          >
            <div
              className={cn(
                'h-full rounded-full transition-all',
                isMine ? 'bg-white' : 'bg-primary',
              )}
              style={{ width: `${progressPercent}%` }}
            />
            <input
              type="range"
              min={0}
              max={duration || 0}
              step={0.1}
              value={currentTime}
              onChange={(e) => {
                const value = parseFloat(e.target.value);
                if (audioRef.current) {
                  audioRef.current.currentTime = value;
                  setCurrentTime(value);
                }
              }}
              disabled={!audioUrl || isLoadingAudio}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
            />
          </div>
        </div>
      </div>
    );
  }

  if (mediaType === 'image') {
    const isGif = fileName.toLowerCase().endsWith('.gif');
    return (
      <div
        className={cn(
          'border-b last:border-b-0 w-full flex flex-col gap-2 px-3 py-2',
          isMine ? 'border-white/15' : 'border-gray-200',
        )}
      >
        <div className="w-64 max-w-full h-40 rounded-lg overflow-hidden flex items-center justify-center bg-black/5 relative">
          {isLoadingImage ? (
            <Loader2 className="w-4 h-4 animate-spin text-gray-500" />
          ) : imageUrl ? (
            <img src={imageUrl} alt={fileName} className="w-full h-full object-contain" />
          ) : (
            <div className="w-full h-full bg-gray-100 text-gray-500 flex items-center justify-center rounded-lg text-xs">
              Unable to load image
            </div>
          )}
          <button
            type="button"
            className="absolute cursor-pointer bg-primary top-2 right-2 h-7 w-7 rounded-md text-white flex items-center justify-center"
            onClick={openPreview}
            aria-label={isGif ? 'Open GIF in large view' : 'Open image in large view'}
          >
            <Expand size={14} />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="text-sm font-medium truncate text-gray-900 min-w-40 max-w-40">
              {fileName}
            </div>
            <div className="text-xs text-gray-500">{isGif ? 'GIF' : 'Image'}</div>
          </div>
          <button
            type="button"
            className="cursor-pointer"
            onClick={downloadFile}
            title="Download"
            disabled={isDownloading}
          >
            {isDownloading ? (
              <Loader2 className="animate-spin text-gray-500 size-4" />
            ) : (
              <DownloadIcon className="text-gray-500 size-4" />
            )}
          </button>
        </div>
      </div>
    );
  }

  if (mediaType === 'video') {
    return (
      <div
        className={cn(
          'border-b last:border-b-0 w-full flex flex-col gap-2 px-3 py-2',
          isMine ? 'border-white/15' : 'border-gray-200',
        )}
      >
        <div className="w-64 max-w-full h-40 rounded-lg overflow-hidden flex items-center justify-center bg-black/5 relative">
          {isLoadingVideo ? (
            <Loader2 className="w-4 h-4 animate-spin text-gray-500" />
          ) : videoUrl ? (
            <video
              src={videoUrl}
              className="w-full h-full object-contain"
              controls
              controlsList="nofullscreen nodownload noremoteplayback"
              playsInline
              preload="metadata"
            />
          ) : (
            <div className="w-full h-full bg-gray-100 text-gray-500 flex items-center justify-center rounded-lg text-xs">
              Unable to load video
            </div>
          )}
          <button
            type="button"
            className="absolute cursor-pointer bg-primary top-2 right-2 h-7 w-7 rounded-md text-white flex items-center justify-center"
            onClick={openPreview}
            aria-label="Open video in large view"
          >
            <Expand size={14} />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex flex-col flex-1 min-w-0">
            <div className="text-sm font-medium truncate text-gray-900 min-w-40 max-w-40">
              {fileName}
            </div>
            <div className="text-xs truncate text-gray-500">Video</div>
          </div>
          <button
            type="button"
            className="cursor-pointer"
            onClick={downloadFile}
            title="Download"
            disabled={isDownloading}
          >
            {isDownloading ? (
              <Loader2 className="animate-spin text-gray-500 size-4" />
            ) : (
              <DownloadIcon className="text-gray-500 size-4" />
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'border-b last:border-b-0 w-full min-h-14 items-center flex gap-2 px-3 py-2',
        isMine ? 'border-white/15 text-white' : 'border-gray-200 text-gray-900',
      )}
    >
      <div className="min-w-9 max-h-9 max-w-9 min-h-9 rounded-lg flex justify-center items-center overflow-hidden bg-gray-100">
        <FileText className="size-4 text-gray-500" />
      </div>
      <div className="flex flex-col flex-1 min-w-0">
        <div className="text-sm font-medium truncate text-gray-900 min-w-40 max-w-40">
          {fileName}
        </div>
        <div className="text-xs truncate text-gray-500">Attachment</div>
      </div>
      <button
        type="button"
        className="cursor-pointer"
        onClick={downloadFile}
        title="Download"
        disabled={isDownloading}
      >
        {isDownloading ? (
          <Loader2 className="animate-spin text-gray-500 size-4" />
        ) : (
          <DownloadIcon className="text-gray-500 size-4" />
        )}
      </button>
    </div>
  );
};

const InnerSidebarInbox = (props: any) => {
  const {
    setSelectedDID,
    selectedDID,
    selectedChat,
    setSelectedChat,
    getNameFromNumber,
    messagesAccess,
    setType,
    type,
    setSmsNumber,
    setShowSendSMSModal,
    faxDIDOptions = [],
    selectedFaxDID,
    setSelectedFaxDID,
    isFaxDIDLoading = false,
    isCompactLayout = false,
  } = props;
  const [isDIDLoaded, setIsDIDLoaded] = useState(false);
  const { getParam, clearAllParams } = useSearchParamManager();
  const [search, setSearch] = useState<string>('');
  const debouncedSearch = useDebounce<string>(search, 300);
  const { user } = useUser();
  const did_number = getParam('did_number');
  const allDIDNumbers = useMemo(() => user?.assigned_did || [], [user?.assigned_did]);
  // const defaultTab = messagesAccess?.send_message
  //   ? 'messages'
  //   : messagesAccess?.send_mms
  //     ? 'messages'
  //     : 'fax';

  useEffect(() => {
    if (!allDIDNumbers?.length) {
      setIsDIDLoaded(true);
      return;
    }

    if (did_number) {
      const data = allDIDNumbers?.find(
        (item: any) => item?.did_number?.replace(/\+/g, '') === did_number?.replace(/\+/g, ''),
      );

      if (data) {
        setSelectedDID({
          label: data?.did_number,
          value: data?.did_number,
          icon: (
            <div className="w-5">
              <Flag phoneNumber={formatPhoneNumber(data?.did_number)} />
            </div>
          ),
        });
      }
    }
    setIsDIDLoaded(true);
  }, [allDIDNumbers?.length, did_number]);

  useEffect(() => {
    if (did_number === undefined || (did_number === null && allDIDNumbers?.length)) {
      const defaultDID = allDIDNumbers?.[0];
      setSelectedDID({
        label: defaultDID?.did_number,
        value: defaultDID?.did_number,
        icon: (
          <div className="w-5">
            <Flag phoneNumber={formatPhoneNumber(defaultDID?.did_number)} />
          </div>
        ),
      });
    }
  }, [allDIDNumbers]);

  return (
    <Tabs
      value={type}
      onValueChange={(e) => {
        setSelectedChat({});
        setType(e);
      }}
      className="flex w-full h-full min-h-0 flex-col gap-2"
    >
      <div className="px-0 w-full">
        <div className="border-b border-gray-200 w-full">
          <TabsList className="flex text-sm font-semibold text-center p-0 rounded-none min-h-10 bg-white">
            {messagesAccess?.send_message && (
              <TabsTrigger
                className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary px-4 text-gray-700 cursor-pointer h-full rounded-none border-b-2 w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs"
                value="messages"
              >
                SMS/MMS
              </TabsTrigger>
            )}
            {!messagesAccess?.send_message && messagesAccess?.send_mms && (
              <TabsTrigger
                className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary px-4 text-gray-700 cursor-pointer h-full rounded-none border-b-2 w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs"
                value="messages"
              >
                SMS/MMS
              </TabsTrigger>
            )}
            {messagesAccess?.send_fax && (
              <TabsTrigger
                // disabled
                className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary px-4 text-gray-700 cursor-pointer h-full rounded-none border-b-2 w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs"
                value="fax"
              >
                FAX
              </TabsTrigger>
            )}
          </TabsList>
        </div>
      </div>
      <div className="px-3">
        <CustomSelect
          options={
            type === 'fax'
              ? faxDIDOptions
              : allDIDNumbers && allDIDNumbers?.length > 0
                ? allDIDNumbers.map((number: any) => ({
                    label: number?.did_number,
                    value: number?.did_number,
                    icon: (
                      <div className="w-5">
                        <Flag phoneNumber={formatPhoneNumber(number?.did_number)} />
                      </div>
                    ),
                  }))
                : []
          }
          handleChange={(val) => {
            if (type === 'fax') {
              setSelectedFaxDID(val);
              setSelectedChat({});
              clearAllParams();
              return;
            }
            setSelectedDID(val);
            clearAllParams();
          }}
          value={type === 'fax' ? selectedFaxDID : selectedDID}
        />
      </div>
      <div className="px-3">
        <Input
          placeholder="Search by name or number"
          className="pl-10"
          IconPosition="left-0 pl-2 inset-y-0"
          value={search}
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith(' ')) return;
            setSearch(value);
          }}
          Icon={<SearchLine className=" text-gray-700" />}
        />
      </div>
      <TabsContent value="messages" className="mt-0 flex-1 min-h-0 overflow-hidden">
        {isDIDLoaded ? (
          <ListItem
            selectedDID={selectedDID}
            setSelectedChat={setSelectedChat}
            selectedChat={selectedChat}
            tabType="messages"
            getNameFromNumber={getNameFromNumber}
            search={debouncedSearch}
            setSmsNumber={setSmsNumber}
            setShowSendSMSModal={setShowSendSMSModal}
            isCompactLayout={isCompactLayout}
          />
        ) : (
          <div className="flex justify-center items-center h-full">
            <Loader variant="blue" />
          </div>
        )}
      </TabsContent>
      <TabsContent value="fax" className="mt-0 flex-1 min-h-0 overflow-hidden">
        {isFaxDIDLoading ? (
          <div className="flex h-full items-center justify-center">
            <Loader variant="blue" />
          </div>
        ) : (
          <ListItem
            selectedDID={selectedFaxDID}
            setSelectedChat={setSelectedChat}
            selectedChat={selectedChat}
            tabType="fax"
            getNameFromNumber={getNameFromNumber}
            search={debouncedSearch}
            isCompactLayout={isCompactLayout}
          />
        )}
      </TabsContent>
    </Tabs>
  );
};

const InboxContent = ({
  selectedDID = {},
  selectedChat,
  getNameFromNumber,
  type,
  onBackToList,
  isCompactLayout = false,
}: {
  selectedDID: any;
  selectedChat: any;
  getNameFromNumber?: any;
  type?: string;
  onBackToList?: () => void;
  isCompactLayout?: boolean;
}) => {
  const { getAllParams } = useSearchParamManager();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [smsListData, setSmsListData] = useState([]);
  const [message, setMessage] = useState('');
  const [mmsFile, setMmsFile] = useState<File | null>(null);
  const [mmsPreviewUrl, setMmsPreviewUrl] = useState<string>('');
  const [emojiOpen, setEmojiOpen] = useState<boolean>(false);
  const [countryCode, seCountryCode] = useState('');
  const params = getAllParams();
  const [expanded, setExpanded] = useState({
    outboundMessage: false,
  });
  const { user } = useUser();
  const companyUuid = user?.company_info?.uuid || user?.company_uuid || '';
  const queryClient = useQueryClient();
  const emojiContainerRef = useRef(null);
  const mmsFileInputRef = useRef<HTMLInputElement | null>(null);
  // text area auto height
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useClickOutside({ current: [emojiContainerRef.current] }, () => setEmojiOpen(false));
  const [showDLCPopup, setShowDLCPopup] = useState(false);
  const [sendMsgAlert, setSendMsgAlert] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);

  const {
    data: smsList,
    refetch,
    isRefetching,
    isFetching,
  } = useQuery({
    queryKey: ['getSMSList', { chat_id: params?.chatId }],
    queryFn: () => getSMSList({ chat_id: params?.chatId, limit: 100 }),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: !!(params?.chatId && selectedDID),
  });

  const { data: dlcStatus } = useQuery({
    queryKey: ['getDLCStatus'],
    queryFn: () => getDLCStatus(),
    select: (data) => data?.data?.data?.result,
  });
  const otherNumber =
    selectedDID?.value?.replace('+', '') === selectedChat?.from?.replace('+', '')
      ? selectedChat?.to
      : selectedChat?.from;
  const isConversationReady = Boolean(selectedChat?._id);

  const smsCountData = count(message);
  const isMMSMode = !!mmsFile;

  useEffect(() => {
    if (otherNumber && otherNumber?.length > 0 && countryList && countryList?.length > 0) {
      const { countryCode = 'US' } = checkPhoneNumberCountry(otherNumber);
      seCountryCode(countryCode);
    }
  }, [otherNumber]);

  const { data: smsInfoData = [] } = useQuery({
    queryKey: ['userSMSInfo', otherNumber],
    queryFn: () =>
      userSMSInfo({
        filter: {
          key: 'DIALPREFIX',
          value: otherNumber?.trim().replace(/\s+/g, ''),
        },
      }),
    select: (data) => data?.data?.data?.result || {},
    enabled: !!otherNumber && otherNumber?.length > 8,
  });

  const { allow_country = [], sms_rates = [], sms: freeSms = 0, sms_used = 0 } = smsInfoData || {};
  const isSmsFree =
    allow_country?.some(({ country_code_iso2 }: any) => country_code_iso2 === countryCode) &&
    freeSms > sms_used;
  const freeSmsLeft = isSmsFree ? freeSms - sms_used : 0;
  const totalSmsCharges = Number(sms_rates?.rate || 0) * smsCountData.messages;
  const balanceAmount = Number(user?.company_info?.amount || 0);
  const chargeableSmsCount = Math.max(smsCountData.messages - freeSmsLeft, 0);

  const smsRate = Number(sms_rates?.rate || 0);
  const chargeableAmount = chargeableSmsCount * smsRate;
  const { credits: smsCredits } = useSmsRateCredits({
    segment: smsCountData.messages,
    phone: otherNumber,
    alpha2code: countryCode,
  });

  const { mutateAsync: sendSMSMutate, isPending: sendSMSLoad } = useMutation({
    mutationKey: ['sendSmsNew'],
    mutationFn: sendSms,
    onSuccess: () => {
      setMessage('');
      setMmsFile(null);
      if (mmsFileInputRef.current) {
        mmsFileInputRef.current.value = '';
      }
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.overflowY = 'hidden';
      }
      queryClient.invalidateQueries({ queryKey: ['getSMSList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['smsListViaDID'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['userSMSInfo'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['getUsersDetails'], exact: false });
      handleAlert({
        type: 'success',
        text: isMMSMode ? (
          'MMS sent successfully'
        ) : (
          <>
            Remaining SMS: {Math.max(0, freeSms - (sms_used + (smsCountData?.messages || 0)))}
            <br />
            SMS Charges: ${chargeableAmount.toFixed(2)}
          </>
        ),
      });
      setSendMsgAlert(false);
    },
    onError: ({ response }: any) => {
      setSendMsgAlert(false);
      handleAlert({
        type: 'error',
        text: response?.data?.error?.message || 'Something went wrong',
      });
    },
  });

  useEffect(() => {
    if (!smsList?.length) return;
    const groupedMessages = smsList.reduce((groups: any, message: any) => {
      const date = new Date(message?.createdAt).toLocaleDateString();
      if (!groups[date]) {
        groups[date] = [];
      }
      groups[date].push(message);
      return groups;
    }, {});

    const sortedGroups =
      groupedMessages &&
      Object.keys(groupedMessages)
        ?.sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
        ?.map((date) => {
          return groupedMessages[date];
        });

    setSmsListData(sortedGroups);
  }, [smsList]);

  const scrollToBottom = () => {
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  useEffect(() => {
    setTimeout(() => {
      scrollToBottom();
    }, 100);
  }, [smsList]);

  const uploadMMSAttachment = async (file: File) => {
    const companyUuid = user?.company_info?.uuid || user?.company_uuid;
    if (!companyUuid) throw new Error('Company uuid not found');

    const uploadRes = await mediaUploadUrl({
      uuid: companyUuid,
      type: 'mms',
      file_name: file?.name,
    });

    const mediaUrl = uploadRes?.data?.data?.result?.url;
    const filename = uploadRes?.data?.data?.result?.file_name;
    if (!mediaUrl || !filename) {
      throw new Error('Failed to generate media upload url');
    }

    const uploadFileResponse = await fetch(mediaUrl, {
      method: 'PUT',
      body: file,
    });
    if (!uploadFileResponse.ok) {
      throw new Error('Failed to upload media file');
    }

    return { mediaUrl, filename };
  };

  async function handleSendSMS() {
    const otherNumber =
      selectedDID?.value?.replaceAll('+', '') === selectedChat?.from?.replaceAll('+', '')
        ? selectedChat?.to
        : selectedChat?.from;
    const senderNumber =
      selectedDID?.value?.replaceAll('+', '') !== selectedChat?.from?.replaceAll('+', '')
        ? selectedChat?.to
        : selectedChat?.from;

    if (sendSMSLoad || isSending) return;

    // Check if the receiver number is USA or international
    const receiverNumber = otherNumber?.startsWith('+') ? otherNumber : `+${otherNumber}`;
    const { isUSA } = checkPhoneNumberCountry(receiverNumber);

    // Check if DLC verification is required for US numbers
    if (isUSA && dlcStatus?.verified === false) {
      setShowDLCPopup(true);
      return;
    }

    const payload: any = {
      isMMS: isMMSMode,
      from: senderNumber?.startsWith('+') ? senderNumber : `+${senderNumber}`,
      to: receiverNumber?.trim().replace(/\s+/g, ''),
      text: message,
    };
    if (!isMMSMode && !String(message || '').trim()) {
      handleAlert({ type: 'error', text: 'Message is required' });
      return;
    }
    setIsSending(true);
    try {
      if (isMMSMode && mmsFile) {
        const uploaded = await uploadMMSAttachment(mmsFile);
        payload.mediaUrl = uploaded.mediaUrl;
        payload.filename = uploaded.filename;
      }

      await sendSMSMutate(payload);
      scrollToBottom();
    } catch (error: any) {
      if (!error?.response) {
        handleAlert({
          type: 'error',
          text: error?.message || 'Failed to upload MMS attachment',
        });
      }
    } finally {
      setIsSending(false);
    }
  }
  const handleRefresh = () => {
    refetch();
    queryClient.invalidateQueries({
      queryKey: ['getSmsNumbersList'],
      exact: false,
    });
  };

  const name = selectedChat?.name
    ? selectedChat?.name
    : selectedChat?.toContactName
      ? selectedChat?.toContactName
      : getNameFromNumber(otherNumber?.replaceAll(' ', ''))?.includes('+')
        ? 'Unknown contact'
        : getNameFromNumber(otherNumber?.replaceAll(' ', ''));

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, []);

  useEffect(() => {
    setMmsFile(null);
    if (mmsFileInputRef.current) {
      mmsFileInputRef.current.value = '';
    }
  }, [type, params?.chatId]);

  useEffect(() => {
    if (!mmsFile) {
      setMmsPreviewUrl('');
      return;
    }
    if (!String(mmsFile?.type || '').startsWith('image/')) {
      setMmsPreviewUrl('');
      return;
    }

    const objectUrl = URL.createObjectURL(mmsFile);
    setMmsPreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [mmsFile]);

  const adjustTextareaHeight = (textarea: HTMLTextAreaElement | null) => {
    if (!textarea) return;
    // Reset height to measure scrollHeight correctly
    textarea.style.height = 'auto';
    const maxHeight = 160; // Tailwind's max-h-40 (40 * 4)
    const newHeight = textarea.scrollHeight;
    if (newHeight > maxHeight) {
      textarea.style.height = `${maxHeight}px`;
      textarea.style.overflowY = 'auto';
    } else {
      textarea.style.height = `${newHeight}px`;
      textarea.style.overflowY = 'hidden';
    }
    // Fix scroll jump issue
    requestAnimationFrame(() => {
      textarea.scrollTop = textarea.scrollHeight;
    });
  };

  const handleInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    adjustTextareaHeight(e.currentTarget);
  };
  return (
    <>
      {params?.chatId ? (
        <div className="w-full h-full bg-gray-50 flex flex-col overflow-hidden">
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
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                ) : null}
                {isConversationReady ? (
                  <>
                    <div className="relative shrink-0">
                      <CustomAvatar name={name} image={selectedChat?.contactPic} type="contact" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-gray-900 sm:text-base">
                        {name}
                      </p>
                      <p className="truncate text-xs text-gray-800 sm:text-sm">{otherNumber}</p>
                    </div>
                  </>
                ) : (
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-900 sm:text-base">
                      Loading conversation...
                    </p>
                    <p className="truncate text-xs text-gray-500 sm:text-sm">
                      Fetching latest messages
                    </p>
                  </div>
                )}
              </div>
              {isConversationReady ? (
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
                    variant={'ghost'}
                    onClick={handleRefresh}
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white"
                  >
                    {isRefetching || isFetching ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Refresh />
                    )}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          {!isConversationReady ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <div className="flex flex-col items-center gap-3 text-center">
                <Loader variant="blue" />
                <p className="text-sm text-gray-600">Loading conversation...</p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-1 flex-col gap-2 overflow-auto p-3 sm:p-4">
                <>
                  {smsListData && smsListData?.length > 0 ? (
                    smsListData?.map((item: any, idx) => {
                      return (
                        <div key={idx}>
                          <div className="my-4 flex items-center justify-center">
                            <p className="rounded-full bg-gray-200 px-4 py-1 text-xs text-gray-700 sm:text-sm">
                              {formatChatDate(item?.[0]?.createdAt)}
                            </p>
                          </div>
                          {item?.map((sms: any, index: any) => {
                            const isOutbound = user?.uuid === sms?.senderId;
                            const messageDate = moment(sms?.createdAt)?.format('HH:mm a');
                            const message = sms?.message || '';
                            const isLong = message.length > CHAT_MAX_LENGTH;
                            const visibleOutboundText = expanded?.outboundMessage
                              ? message
                              : message.slice(0, CHAT_MAX_LENGTH) + (isLong ? '...' : '');
                            const visibleMessageText =
                              insertSoftBreaksIntoLongWords(visibleOutboundText);
                            const isMMSMessage =
                              String(sms?.messageMimeType || '').toLowerCase() === 'mms';
                            const mmsMediaUrl = isMMSMessage
                              ? getMMSMediaUrl(sms, companyUuid)
                              : '';
                            const status = sms?.dlrStatus || '';

                            return (
                              <div key={`${sms?.date}-${index}`}>
                                {isOutbound ? (
                                  <div className="flex flex-col items-end py-2">
                                    <div className="flex justify-between gap-1">
                                      <small className="text-xs text-gray-900">{messageDate}</small>
                                    </div>
                                    <div className="flex w-full justify-end">
                                      <div className="flex w-fit max-w-[85%] flex-row gap-2 rounded rounded-tl-lg rounded-bl-lg rounded-br-lg bg-ucass-primary-200 px-3 py-2 text-sm text-black sm:max-w-[72%] xl:max-w-[50%]">
                                        <div className="flex flex-col gap-1">
                                          {String(visibleOutboundText || '').trim() ? (
                                            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                              {visibleMessageText}
                                            </p>
                                          ) : null}
                                          {isMMSMessage && mmsMediaUrl ? (
                                            <div className="mt-1 w-full overflow-hidden rounded-lg bg-white/60">
                                              <MMSAttachmentPreview
                                                sms={sms}
                                                companyUuid={companyUuid}
                                                isMine
                                              />
                                            </div>
                                          ) : null}
                                          <div className="flex w-full items-center justify-between gap-3">
                                            {messageStatus(status)}
                                            {isLong && (
                                              <div className="flex justify-end">
                                                <button
                                                  onClick={() =>
                                                    setExpanded((prev) => ({
                                                      ...prev,
                                                      outboundMessage: !prev.outboundMessage,
                                                    }))
                                                  }
                                                  className="cursor-pointer font-semibold text-gray-800 underline underline-offset-2"
                                                >
                                                  <p>
                                                    {expanded?.outboundMessage
                                                      ? 'Show less'
                                                      : 'Show more'}
                                                  </p>
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex items-start gap-3 py-2">
                                    <div className="flex shrink-0 items-center">
                                      <div className="relative">
                                        <div className="flex items-center justify-center rounded-full">
                                          <CustomAvatar name={name} />
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex w-full min-w-0 flex-col">
                                      <div className="flex items-center gap-1">
                                        <small className="text-xs text-gray-900">
                                          {messageDate}
                                        </small>
                                      </div>
                                      <div className="flex w-full justify-start">
                                        <div className="flex w-fit max-w-[85%] flex-row gap-2 rounded rounded-tr-lg rounded-br-lg rounded-bl-lg border border-gray-300 px-3 py-2 text-sm sm:max-w-[72%] xl:max-w-[50%]">
                                          <div className="flex flex-col gap-1 text-gray-800">
                                            {String(visibleOutboundText || '').trim() ? (
                                              <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                                {visibleMessageText}
                                              </p>
                                            ) : null}
                                            {isMMSMessage && mmsMediaUrl ? (
                                              <div className="mt-1 w-full overflow-hidden rounded-lg">
                                                <MMSAttachmentPreview
                                                  sms={sms}
                                                  companyUuid={companyUuid}
                                                />
                                              </div>
                                            ) : null}
                                            {isLong && (
                                              <div className="flex justify-end">
                                                <button
                                                  onClick={() =>
                                                    setExpanded((prev) => ({
                                                      ...prev,
                                                      outboundMessage: !prev.outboundMessage,
                                                    }))
                                                  }
                                                  className="cursor-pointer font-semibold text-gray-800 underline underline-offset-2"
                                                >
                                                  <p>
                                                    {expanded?.outboundMessage
                                                      ? 'Show less'
                                                      : 'Show more'}
                                                  </p>
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })
                  ) : (
                    <div className="mx-auto flex h-full w-full flex-col items-center justify-center gap-1 py-5">
                      <img src={NotFound} alt="BusyImage" className="min-w-36 w-36" />
                      <p className="text-md font-medium text-gray-900">No message(s) found!</p>
                    </div>
                  )}
                  <div ref={containerRef} />
                </>
              </div>

              <div className="flex w-full flex-col justify-between gap-3 border-t border-gray-200 bg-white p-3 sm:p-4">
                {!isMMSMode ? (
                  <div className="flex w-full flex-col gap-1 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:text-sm">
                    <span className="flex flex-wrap gap-x-3 gap-y-1">
                      <p className="leading-normal font-medium">
                        Chars Used -{' '}
                        <span className="font-normal text-gray-500">{smsCountData.length}</span>
                      </p>
                      <p className="leading-normal font-medium">
                        Chars in SMS -{' '}
                        <span className="font-normal text-gray-500">
                          {smsCountData.characterPerMessage}
                        </span>
                      </p>
                    </span>
                    <p className="leading-normal font-medium">
                      SMS Count (max 5):{' '}
                      <span className="font-normal text-gray-500">{smsCountData.messages}</span>
                    </p>
                  </div>
                ) : null}
                {mmsFile && type !== 'fax' ? (
                  <div className="flex w-full items-center">
                    <div className="relative h-16 w-16 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                      {mmsPreviewUrl ? (
                        <img
                          src={mmsPreviewUrl}
                          alt={mmsFile?.name || 'attachment'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gray-50">
                          {String(mmsFile?.type || '').startsWith('video/') ? (
                            <FileVideo2 className="h-6 w-6 text-gray-500" />
                          ) : String(mmsFile?.type || '').startsWith('audio/') ? (
                            <FileAudio2 className="h-6 w-6 text-gray-500" />
                          ) : (
                            <FileText className="h-6 w-6 text-gray-500" />
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full border border-white bg-red-500 text-white"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setMmsFile(null);
                          if (mmsFileInputRef.current) {
                            mmsFileInputRef.current.value = '';
                          }
                        }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ) : null}
                <div className="relative flex w-full flex-col gap-3 sm:flex-row sm:items-end">
                  <div
                    className={cn(
                      'w-full rounded-lg border p-2 text-sm transition-colors',
                      sendSMSLoad || isSending
                        ? 'cursor-not-allowed border-gray-300 bg-gray-100'
                        : 'border-gray-200 bg-white',
                    )}
                  >
                    <textarea
                      placeholder="Write a message..."
                      rows={1}
                      className={cn(
                        'min-h-[28px] w-full min-w-0 max-h-36 border-0 text-sm shadow-none resize-none focus:ring-0 focus-visible:shadow-none focus-visible:outline-0',
                        sendSMSLoad || isSending
                          ? 'cursor-not-allowed bg-gray-100 text-gray-600 placeholder:text-gray-500'
                          : 'bg-transparent text-gray-900 placeholder:text-gray-700',
                      )}
                      value={message}
                      ref={textareaRef}
                      onInput={handleInput}
                      onChange={(e) => {
                        const value = e.target.value.replace(/^\s+/, '');
                        const limitedValue = trimToSmsCountLimit(value);
                        setMessage(limitedValue);
                      }}
                      disabled={sendSMSLoad || isSending}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.shiftKey) {
                          e.preventDefault();
                          setMessage((prevMessage) => {
                            return trimToSmsCountLimit(`${prevMessage}\n`);
                          });
                          return;
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (!isMMSMode && smsCountData.messages > freeSmsLeft) {
                            setSendMsgAlert(true);
                          } else {
                            handleSendSMS();
                          }
                        }
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:mb-2 sm:w-auto sm:justify-end">
                    {type !== 'fax' ? (
                      <div className="flex min-h-6 items-center gap-2">
                        <input
                          ref={mmsFileInputRef}
                          type="file"
                          accept="image/*,audio/*,video/*"
                          className="hidden"
                          onClick={(e) => {
                            (e.target as HTMLInputElement).value = '';
                          }}
                          onChange={(e) => {
                            const selectedFile = e.target.files?.[0] || null;
                            if (selectedFile && !isAllowedMMSFile(selectedFile)) {
                              handleAlert({
                                type: 'error',
                                text: 'Only image, audio, or video files are allowed',
                              });
                              setMmsFile(null);
                              (e.target as HTMLInputElement).value = '';
                              return;
                            }
                            setMmsFile(selectedFile);
                          }}
                        />
                        <button
                          type="button"
                          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center"
                          onClick={() => mmsFileInputRef.current?.click()}
                        >
                          <Paperclip className="h-5 w-5 text-gray-500" />
                        </button>
                      </div>
                    ) : null}
                    <div className="relative flex cursor-pointer items-center">
                      <div
                        className="emoji-container absolute right-0 bottom-[2.5rem] z-20 max-w-[calc(100vw-2rem)]"
                        ref={emojiContainerRef}
                      >
                        <EmojiPicker
                          className="border-gray-200"
                          lazyLoadEmojis
                          open={emojiOpen}
                          onEmojiClick={(data) => {
                            setMessage((prev) =>
                              trimToSmsCountLimit(`${prev}${data?.emoji || ''}`),
                            );
                            setEmojiOpen(false);
                          }}
                        />
                      </div>
                      <div
                        className="flex h-6 w-6 cursor-pointer items-center justify-center"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setEmojiOpen((prev: boolean) => !prev);
                        }}
                      >
                        <EmojiICon className="h-5 w-5 text-gray-500" />
                      </div>
                    </div>
                    <div
                      className={`flex h-[35px] w-[35px] min-w-[35px] items-center justify-center rounded-full bg-primary text-white ${
                        sendSMSLoad || isSending
                          ? 'cursor-not-allowed opacity-70'
                          : 'cursor-pointer hover:bg-gray-100 hover:text-gray-900/80'
                      }`}
                      onClick={() => {
                        if (sendSMSLoad || isSending) return;
                        if (!isMMSMode && smsCountData.messages > freeSmsLeft) {
                          setSendMsgAlert(true);
                        } else {
                          handleSendSMS();
                        }
                      }}
                    >
                      {sendSMSLoad || isSending ? (
                        <Loader variant="white" />
                      ) : (
                        <Send className="h-5 w-5" />
                      )}
                    </div>
                  </div>
                </div>
                {!isMMSMode ? (
                  <p className="text-xs">
                    SMS Charges:{' '}
                    <span className="text-red-500">${smsCredits.toFixed(2)}</span>
                  </p>
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 py-5 mx-auto">
          <img src={NotFound} alt="BusyImage" className="min-w-36 w-36" />
          <p className="text-md font-medium text-gray-900">
            {type === 'fax' ? 'No FAX yet' : 'No conversations yet'}
          </p>
          <p className="text-md text-gray-700 text-center px-4">
            {type === 'fax'
              ? 'Send a fax to see it appear here'
              : 'Start a new message to begin texting.'}
          </p>
        </div>
      )}
      <DLCVerificationPopup open={showDLCPopup} setOpen={setShowDLCPopup} />
      {!isMMSMode && sendMsgAlert && (
        <AlertConfirm
          open={sendMsgAlert}
          setOpen={setSendMsgAlert}
          onConfirm={handleSendSMS}
          descriptionTextComp={getSmsAlert({
            freeSmsLeft,
            smsCount: smsCountData.messages,
            balanceAmount,
            totalSmsCharges,
          })}
          apiLoading={sendSMSLoad || isSending}
          showButton={!(balanceAmount <= 0)}
          headerText={balanceAmount <= 0 ? 'Alert' : 'Confirm'}
        />
      )}
    </>
  );
};

const Inbox = () => {
  const { clearAllParams, getAllParams, removeParam } = useSearchParamManager();
  const [showSendSMSModal, setShowSendSMSModal] = useState(false);
  const [showSendFaxModal, setShowSendFaxModal] = useState(false);
  const [selectedDID, setSelectedDID] = useState({});
  const [selectedFaxDID, setSelectedFaxDID] = useState<any>({});
  const [selectedChat, setSelectedChat] = useState({});
  const [smsNumber, setSmsNumber] = useState('');
  const [faxNumber, setFaxNumber] = useState('');
  const [isFaxFromDisabled, setIsFaxFromDisabled] = useState(false);

  const [isCompactLayout, setIsCompactLayout] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false,
  );
  const { formState, number, chatId, faxMessageId } = getAllParams();
  const { data: dataFetchContact } = useFetchContact();
  const { features } = useCompanyFeatures();
  const messagesAccess = features?.plan_features?.messages?.action || {};
  const canUseMessages = Boolean(messagesAccess?.send_message || messagesAccess?.send_mms);
  const canUseFax = Boolean(messagesAccess?.send_fax);
  const [type, setType] = useState<string>('messages');
  const hasActiveConversation = type === 'fax' ? Boolean(faxMessageId) : Boolean(chatId);
  const { data: faxAssignedNumbers = EMPTY_FAX_DID_NUMBERS, isLoading: isFaxDIDLoading } = useQuery(
    {
      queryKey: ['faxAssignedDidNumbers', FAX_ASSIGNED_DID_PAYLOAD],
      queryFn: () => getFaxAssignedDidNumbers(FAX_ASSIGNED_DID_PAYLOAD),
      select: (response) => {
        const result = response?.data?.data?.result;
        if (Array.isArray(result)) return result;
        if (Array.isArray(result?.rows)) return result.rows;
        if (Array.isArray(result?.data)) return result.data;
        return EMPTY_FAX_DID_NUMBERS;
      },
      enabled: Boolean(messagesAccess?.send_fax),
    },
  );
  const faxDIDOptions = useMemo(() => {
    const seenNumbers = new Set<string>();

    return faxAssignedNumbers.reduce((options: any[], item: any) => {
      const number = getFaxDidNumber(item);
      const normalizedNumber = number.replace(/\+/g, '');
      if (!number || seenNumbers.has(normalizedNumber)) return options;
      seenNumbers.add(normalizedNumber);

      options.push({
        label: number,
        value: number,
        icon: (
          <div className="w-5">
            <Flag phoneNumber={formatPhoneNumber(number)} />
          </div>
        ),
      });
      return options;
    }, []);
  }, [faxAssignedNumbers]);

  useEffect(() => {
    if (isFaxDIDLoading) return;

    setSelectedFaxDID((current: any) => {
      if (!faxDIDOptions.length) return current?.value ? {} : current;
      const currentNumber = String(current?.value || '').replace(/\+/g, '');
      return (
        faxDIDOptions.find((option: any) => option.value.replace(/\+/g, '') === currentNumber) ||
        faxDIDOptions[0]
      );
    });
  }, [faxDIDOptions, isFaxDIDLoading]);
  const openSendModal = () => {
    setShowSendSMSModal(true);
  };
  const getNameFromNumber = (number: string = '') => {
    const contact = dataFetchContact?.[number] || null;
    if (contact) {
      return `${contact?.first_name || ''} ${contact?.last_name || ''}`;
    } else {
      return number;
    }
  };

  // Keep the selected tab when it is allowed and only fall back when access changes.
  useEffect(() => {
    setType((currentType) => {
      const canUseCurrentTab =
        (currentType === 'messages' && canUseMessages) || (currentType === 'fax' && canUseFax);

      if (canUseCurrentTab) return currentType;
      if (canUseMessages) return 'messages';
      if (canUseFax) return 'fax';
      return 'messages';
    });
  }, [canUseFax, canUseMessages]);

  // Keep SMS and fax conversation state isolated when switching tabs.
  useEffect(() => {
    if (type === 'fax' && chatId) {
      setSelectedChat({});
      removeParam('chatId');
    } else if (type === 'messages' && faxMessageId) {
      setSelectedChat({});
      removeParam('faxMessageId');
    }
  }, [chatId, faxMessageId, type]);

  useEffect(() => {
    if (formState === 'contact' && number) {
      setSmsNumber(number);
      setShowSendSMSModal(true);
    }
  }, [formState, number]);

  useEffect(() => {
    const handleResize = () => {
      setIsCompactLayout(window.innerWidth < 1280);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleBackToList = () => {
    setSelectedChat({});
    removeParam(type === 'fax' ? 'faxMessageId' : 'chatId');
  };

  return (
    <div className="w-full h-full min-h-0 flex overflow-hidden bg-white">
      <section
        className={cn(
          'h-full min-h-0 bg-white',
          isCompactLayout
            ? hasActiveConversation
              ? 'hidden'
              : 'w-full'
            : 'w-full min-w-0 lg:min-w-[19rem] lg:max-w-[19rem] xl:min-w-[22rem] xl:max-w-[22rem]',
        )}
      >
        <PageSidebarLayout
          title="Inbox"
          fullHeightOnMobile
          action={
            messagesAccess?.send_message || messagesAccess?.send_mms || messagesAccess?.send_fax ? (
              <DropdownMenu>
                <DropdownMenuTrigger>
                  <div
                    className={
                      'cursor-pointer flex items-center justify-center rounded-full w-10 h-10 bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white'
                    }
                  >
                    <AddCircle className="w-6 h-6" />
                  </div>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {messagesAccess?.send_message || messagesAccess?.send_mms ? (
                    <DropdownMenuItem
                      className="cursor-pointer"
                      onClick={() => {
                        setSmsNumber('');
                        openSendModal();
                      }}
                    >
                      <PlainLine className="text-gray-900 w-8 h-8" /> Send New Message
                    </DropdownMenuItem>
                  ) : null}
                  {messagesAccess?.send_fax ? (
                    <DropdownMenuItem
                      className="cursor-pointer"
                      onClick={() => {
                        setFaxNumber('');
                        setIsFaxFromDisabled(false);
                        setShowSendFaxModal(true);
                      }}
                    >
                      <FileText className="ml-1 mr-2 h-6 w-6 text-gray-900" /> Send New Fax
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null
          }
          content={
            <InnerSidebarInbox
              type={type}
              setSelectedDID={setSelectedDID}
              selectedDID={selectedDID}
              selectedChat={selectedChat}
              setSelectedChat={setSelectedChat}
              getNameFromNumber={getNameFromNumber}
              messagesAccess={messagesAccess}
              setType={setType}
              setSmsNumber={setSmsNumber}
              faxDIDOptions={faxDIDOptions}
              selectedFaxDID={selectedFaxDID}
              setSelectedFaxDID={setSelectedFaxDID}
              isFaxDIDLoading={isFaxDIDLoading}
              isCompactLayout={isCompactLayout}
              setShowSendSMSModal={(value: boolean) => {
                if (value) {
                  openSendModal();
                } else {
                  setShowSendSMSModal(false);
                }
              }}
            />
          }
        />
      </section>
      <section
        className={cn(
          'h-full min-h-0 w-full min-w-0 flex-1 bg-white',
          isCompactLayout ? (hasActiveConversation ? 'block' : 'hidden') : 'block',
        )}
      >
        {type === 'fax' ? (
          <FaxContent
            selectedDID={selectedFaxDID}
            selectedChat={selectedChat}
            getNameFromNumber={getNameFromNumber}
            onBackToList={isCompactLayout ? handleBackToList : undefined}
            onSendNewFax={(number) => {
              setFaxNumber(number);
              setIsFaxFromDisabled(true);
              setShowSendFaxModal(true);
            }}
            isCompactLayout={isCompactLayout}
          />
        ) : (
          <InboxContent
            selectedDID={selectedDID}
            selectedChat={selectedChat}
            getNameFromNumber={getNameFromNumber}
            type={type}
            onBackToList={isCompactLayout ? handleBackToList : undefined}
            isCompactLayout={isCompactLayout}
          />
        )}
      </section>
      {showSendSMSModal && (
        <>
          <SideDrawer
            isOpen={showSendSMSModal}
            handleClose={() => setShowSendSMSModal(false)}
            isHeader={true}
            width="500px"
            enableResponsive
            responsiveWidth="96vw"
            responsiveBreakpoint={1024}
            content={
              <SendSMSModal
                handleClose={() => {
                  if (formState === 'contact' && number) {
                    clearAllParams();
                  }
                  setShowSendSMSModal(false);
                }}
                defaultNumber={smsNumber}
                selectedDID={selectedDID}
              />
            }
          />
        </>
      )}
      {showSendFaxModal ? (
        <SideDrawer
          isOpen={showSendFaxModal}
          handleClose={() => setShowSendFaxModal(false)}
          isHeader={true}
          width="500px"
          enableResponsive
          responsiveWidth="96vw"
          responsiveBreakpoint={1024}
          content={
            <SendFaxModal
              defaultNumber={faxNumber}
              faxDIDOptions={faxDIDOptions}
              selectedDID={selectedFaxDID}
              isFromDisabled={isFaxFromDisabled}
              handleClose={() => setShowSendFaxModal(false)}
            />
          }
        />
      ) : null}
    </div>
  );
};

export default Inbox;
