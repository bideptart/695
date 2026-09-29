import { useSocketEvents } from '@/hooks/use-socket-events';
import { darkenColor, getEnv, lightenColorWithAlpha, stringToColour } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import { useUser } from '@/hooks/use-user';
import BusyImage from '@/assets/images/status/busy.png';
import DNDImage from '@/assets/images/status/do-not-disturb.png';
import CustomTooltip from './custom-tooltip';
import UserLoginActivityModal from './userLoginActivityModal';
import LightBoxPreview from '@/pages/messenger/chat/message-item/lightbox-preview';
import {
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForMember,
} from '@/pages/monitoring/live-call-helpers';
import { fetchAuthenticatedMediaObjectUrl } from '@/hooks/use-authenticated-media';

const avatarObjectUrlCache = new Map<string, string>();
const avatarFetchPromiseCache = new Map<string, Promise<string>>();

const getAvatarSourceMeta = (
  image: string,
  companyUuid: string,
  type: string,
): { directSrc: string; apiMediaUrl: string } => {
  if (!image) {
    return { directSrc: '', apiMediaUrl: '' };
  }

  if (image.includes('blob') || image.startsWith('data:')) {
    return { directSrc: image, apiMediaUrl: '' };
  }

  return {
    directSrc: '',
    apiMediaUrl: `${getEnv().VITE_API_BASE_URL}/api/media/${companyUuid}/${type}/${image}`,
  };
};

const getCachedAvatarObjectUrl = async (apiMediaUrl: string) => {
  const cachedObjectUrl = avatarObjectUrlCache.get(apiMediaUrl);
  if (cachedObjectUrl) return cachedObjectUrl;

  const inFlightRequest = avatarFetchPromiseCache.get(apiMediaUrl);
  if (inFlightRequest) return inFlightRequest;

  const request = fetchAuthenticatedMediaObjectUrl(apiMediaUrl)
    .then((objectUrl) => {
      avatarObjectUrlCache.set(apiMediaUrl, objectUrl);
      avatarFetchPromiseCache.delete(apiMediaUrl);
      return objectUrl;
    })
    .catch((error) => {
      avatarFetchPromiseCache.delete(apiMediaUrl);
      throw error;
    });

  avatarFetchPromiseCache.set(apiMediaUrl, request);
  return request;
};

export const statusImageLookup: any = {
  busy: <img src={BusyImage} alt="BusyImage" className="h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-background" />,
  dnd: <img src={DNDImage} alt="DNDImage" className="h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-background" />,
  online: <div className="h-2 w-2 rounded-full bg-green-500 ring-2 ring-white dark:ring-background" />,
  offline: <div className="h-2 w-2 rounded-full bg-zinc-400 ring-2 ring-white dark:ring-background" />,
  call: <div className="h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-background" />,
};

interface AvatarProps {
  size?: string;
  name?: string;
  showPresence?: boolean;
  extension?: string;
  image?: string;
  type?: string;
  grouped?: boolean;
  isActivityInfo?: boolean;
  textClass?: string;
}
const CustomAvatar = ({
  name = '',
  size = '40',
  showPresence = false,
  extension = '',
  image = '',
  grouped = false,
  type = 'profile',
  isActivityInfo = true,
  textClass,
}: AvatarProps) => {
  const { usersOnlineStatus, liveCalls, eventLiveCallsData } = useSocketEvents();
  const liveCallsData = getMonitoringLiveCalls(liveCalls, eventLiveCallsData);
  const { user } = useUser();
  const companyUuid = user?.company_info?.uuid || '';
  const { directSrc, apiMediaUrl } = useMemo(
    () => getAvatarSourceMeta(image || '', companyUuid, type),
    [image, companyUuid, type],
  );
  const [mediaUrl, setMediaUrl] = useState(
    () => directSrc || (apiMediaUrl ? avatarObjectUrlCache.get(apiMediaUrl) || '' : ''),
  );
  const [hasImageError, setHasImageError] = useState(false);

  const [modalState, setModalState] = useState<{ isModalOpen: boolean; selectedUser: any }>({
    isModalOpen: false,
    selectedUser: null,
  });
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  useEffect(() => {
    let isCancelled = false;
    setHasImageError(false);

    if (!image) {
      setMediaUrl('');
      return;
    }

    if (directSrc) {
      setMediaUrl(directSrc);
      return () => {
        isCancelled = true;
      };
    }

    if (!apiMediaUrl) {
      setMediaUrl('');
      return () => {
        isCancelled = true;
      };
    }

    const cachedObjectUrl = avatarObjectUrlCache.get(apiMediaUrl);
    if (cachedObjectUrl) {
      // Apply cached url synchronously to avoid initials flicker on remount/rerender.
      setMediaUrl(cachedObjectUrl);
      return () => {
        isCancelled = true;
      };
    }

    getCachedAvatarObjectUrl(apiMediaUrl)
      .then((cachedUrl) => {
        if (!isCancelled) setMediaUrl(cachedUrl);
      })
      .catch((err) => {
        if (!isCancelled) {
          setMediaUrl('');
          setHasImageError(true);
        }
        console.log(err);
      });

    return () => {
      isCancelled = true;
    };
  }, [image, directSrc, apiMediaUrl]);
  const normalizedExtension = useMemo(() => String(extension ?? '').trim(), [extension]);
  const activeUser = useMemo(() => {
    if (!normalizedExtension || !Array.isArray(usersOnlineStatus)) return null;
    return (
      usersOnlineStatus.find(
        (statusUser: any) => String(statusUser?.userId ?? '').trim() === normalizedExtension,
      ) || null
    );
  }, [usersOnlineStatus, normalizedExtension]);

  const isOnCall = useMemo(() => {
    const callFromLiveCalls = Array.isArray(liveCallsData)
      ? liveCallsData.some(
        (callItem: any) =>
          isActiveMonitoringCall(callItem) &&
          isMonitoringCallForMember(callItem, normalizedExtension),
      )
      : false;
    return callFromLiveCalls || Boolean(activeUser?.onCall);
  }, [liveCallsData, normalizedExtension, activeUser?.onCall]);

  const isOnline = Boolean(activeUser?.online);
  const userStatus = String(activeUser?.status || '').toLowerCase();
  const status = isOnCall ? 'call' : isOnline ? userStatus || 'online' : 'offline';

  const NAME = name;
  const nameColour = stringToColour(NAME);
  const lightColor = darkenColor(`${nameColour}`, 90);
  const darkColor = lightenColorWithAlpha(`${nameColour}`, 5);

  const handleAvatarImageError = () => {
    setHasImageError(true);
    setMediaUrl('');
    if (apiMediaUrl) {
      const cachedObjectUrl = avatarObjectUrlCache.get(apiMediaUrl);
      if (cachedObjectUrl) {
        avatarObjectUrlCache.delete(apiMediaUrl);
        URL.revokeObjectURL(cachedObjectUrl);
      }
      avatarFetchPromiseCache.delete(apiMediaUrl);
    }
  };

  return (
    <>
      <div
        style={{
          width: `${size}px`,
          minWidth: `${size}px`,
          height: `${size}px`,
          background: '#FFFFFF',
        }}
        className={`relative cursor-pointer rounded-full border border-white dark:border-background`}
        onClick={(e) => {
          if (image && mediaUrl && !hasImageError) {
            e.stopPropagation();
            setIsLightboxOpen(true);
          } else if (activeUser && activeUser?.sessions?.length && isActivityInfo && !grouped) {
            setModalState({ isModalOpen: true, selectedUser: activeUser });
          }
        }}
      >
        {showPresence && (
          <div className="absolute -bottom-px -right-px z-10 flex items-center justify-center">
            <CustomTooltip
              text={
                <div className={status === 'dnd' ? '' : 'capitalize'}>
                  {status === 'dnd' ? 'DND' : status}
                </div>
              }
            >
              {statusImageLookup[status]}
            </CustomTooltip>
          </div>
        )}
        {image && mediaUrl && !hasImageError ? (
          <img
            src={mediaUrl}
            className="w-full h-full rounded-full border"
            alt=""
            onError={handleAvatarImageError}
          />
        ) : (
          <div
            style={{
              color: lightColor,
              background: darkColor,
              gap: '1.5px',
            }}
            className={`flex items-center rounded-full justify-center font-bold h-full w-full ${textClass || 'text-sm'}`}
          >
            <span className="">{NAME?.split(' ')?.[0]?.charAt(0)?.toUpperCase()}</span>
            {(() => {
              const second = NAME?.split(' ')?.find((part, i) => i > 0 && part && !part.startsWith('('));
              return second ? <span className="">{second.charAt(0).toUpperCase()}</span> : null;
            })()}
          </div>
        )}
      </div>
      {modalState?.isModalOpen && (
        <UserLoginActivityModal
          modalState={modalState?.isModalOpen}
          setModalState={() => setModalState({ isModalOpen: false, selectedUser: null })}
          selectedUser={modalState?.selectedUser}
        />
      )}
      {isLightboxOpen && (
        <LightBoxPreview
          open={isLightboxOpen}
          onClose={() => setIsLightboxOpen(false)}
          mediaUrl={mediaUrl}
          alt={NAME || 'Avatar'}
          type="image"
          senderName={NAME}
          senderAvatar={mediaUrl}
        />
      )}
    </>
  );
};

export default CustomAvatar;
