import { useSocketEvents } from '@/hooks/use-socket-events';
import { darkenColor, getEnv, lightenColorWithAlpha, stringToColour } from '@/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import { useUser } from '@/hooks/use-user';
import BusyImage from '@/assets/images/status/busy.png';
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

/* Do Not Disturb: a red disc with a white bar - the sign people know from
   Teams and Slack. The old orange-to-yellow icon read as a small orange dot at
   this size, next to the green of Available (owner, 9 Oct 2026). The bar is
   what tells it apart from the plain red dot of a call in progress. */
export const DndDot = ({ size = 10 }: { size?: number }) => (
  <span
    role="img"
    aria-label="Do not disturb"
    data-status="dnd"
    className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-red-600 ring-1 ring-white"
    style={{ width: size, height: size }}
  >
    <span
      className="block rounded-full bg-white"
      style={{ width: Math.max(4, Math.round(size * 0.55)), height: Math.max(1.5, size * 0.16) }}
    />
  </span>
);

export const statusImageLookup: any = {
  busy: <img src={BusyImage} alt="BusyImage" className="w-2.5 h-2.5" />,
  dnd: <DndDot size={10} />,
  online: <div className="w-2 h-2 rounded-full bg-green-500" />,
  offline: <div className="w-2 h-2 rounded-full bg-gray-500" />,
  call: <div className="w-2 h-2 rounded-full bg-red-500" />,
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
  /* Set where the avatar is decoration rather than something to open - the
     profile menu, for one. Clicking an avatar normally enlarges the picture,
     which in that menu swallowed the click: people aiming for their profile
     details got a full-screen photo and had to dismiss it and click again. */
  disablePreview?: boolean;
  textClass?: string;
  /* Your own avatar only: Do Not Disturb that the presence broadcast does not
     carry - the My Phone switch or the schedule in force (hooks/use-my-dnd).
     When set, the dot reads Do Not Disturb and this is its tooltip. A call in
     progress still shows as a call. */
  dndNote?: string | null;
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
  disablePreview = false,
  textClass,
  dndNote = null,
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
  const status = isOnCall
    ? 'call'
    : isOnline
      ? dndNote
        ? 'dnd'
        : userStatus || 'online'
      : 'offline';

  const NAME = name;
  const nameColour = stringToColour(NAME);
  const lightColor = darkenColor(`${nameColour}`, 90);
  const darkColor = lightenColorWithAlpha(`${nameColour}`, 5);

  /* The two things a click on an avatar can do, named once so the cursor and
     the handler cannot disagree about whether it is clickable. */
  const canPreview = !disablePreview && Boolean(image) && Boolean(mediaUrl) && !hasImageError;
  const canOpenActivity = Boolean(
    activeUser && activeUser?.sessions?.length && isActivityInfo && !grouped,
  );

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
        /* A pointer cursor only when a click actually does something. With the
           preview off and no activity panel to open, this is a picture, and
           saying "click me" when nothing happens is its own small lie. */
        className={`mcm-avatar rounded-full border border-white relative ${
          canPreview || canOpenActivity ? 'cursor-pointer' : 'cursor-default'
        }`}
        onClick={(e) => {
          if (canPreview) {
            e.stopPropagation();
            setIsLightboxOpen(true);
          } else if (canOpenActivity) {
            setModalState({ isModalOpen: true, selectedUser: activeUser });
          }
        }}
      >
        {showPresence && (
          /* The dot is 8px and lands correctly on the avatar's lower-right,
             but it used to be centred inside a transparent box the full size
             of the avatar, pinned at -90% - so every presence avatar trailed a
             dead 36px box about 31px off its right edge. On the rightmost
             avatar in a header that box crossed the window and gave the page a
             horizontal scrollbar. The box now hugs the dot. */
          <div
            className="absolute flex items-center justify-center"
            style={{
              right: `-${Math.max(2, Math.round(Number(size || 36) * 0.08))}px`,
              bottom: `${Math.round(Number(size || 36) * 0.04)}px`,
              width: `${Math.round(Number(size || 36) * 0.34)}px`,
              height: `${Math.round(Number(size || 36) * 0.34)}px`,
              background: 'transparent',
              pointerEvents: 'none',
            }}
          >
            <CustomTooltip
              text={
                <div className={status === 'dnd' ? '' : 'capitalize'}>
                  {status === 'dnd' ? dndNote || 'DND' : status}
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
            className={`flex items-center rounded-full justify-center text-sm font-bold h-full w-full ${textClass}`}
          >
            <span className="">{NAME?.split(' ')?.[0]?.charAt(0)?.toUpperCase()}</span>
            {NAME?.split(' ')?.[1] ? (
              <span className="">{NAME?.split(' ')?.[1]?.charAt(0)?.toUpperCase()}</span>
            ) : null}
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
