import { useUser } from '@/hooks/use-user';
import { useState } from 'react';
import { Icon } from '@/assets/icons/icon';
import { useNavigate } from 'react-router-dom';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useMyPresence, presenceQualifier } from '@/hooks/use-my-presence';
import { useMyPresenceControl } from '@/hooks/use-presence-control';
import { DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { presenceStatusArray, statusImageLookup } from '../constants';
import CustomAvatar from '../../custom-avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import packageJson from '../../../../../package.json';
import { useMutation } from '@tanstack/react-query';
import { logout } from '@/services/api';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';

const AvatarContent = ({ setProfileState }: any) => {
  const { user, handleRemoveUser } = useUser();
  const [showPresence, setShowPresence] = useState(false);
  const firstName = user?.user_info?.first_name || '';
  const lastName = user?.user_info?.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim();
  const phone = user?.user_info?.phone ? String(user.user_info.phone) : '';

  const { disconnectSocket } = useSocketEvents();
  const navigate = useNavigate();
  const { features } = useCompanyFeatures();
  // Resolved in one place so the header chip and this menu always agree.
  const { status: effectiveSocketStatus, label: presenceLabel } = useMyPresence();

  /* Presence writes go through the shared control rather than a second copy of
     the same logic. The copy that used to live here carried neither `greetings`
     nor `settings`, and `/api/user/update` treats a missing field as a cleared
     one - so every status change from this menu, which is the most used
     presence control in the product, silently erased the person's voicemail
     greeting and their personal settings. The shared hook carries both, sends
     the real on-call flag instead of a hard-coded false, and declines to write
     while a call is up. */
  const { setMyPresence, isOnCall } = useMyPresenceControl();
  const presenceNote = presenceQualifier(effectiveSocketStatus, { onCall: isOnCall });

  const handleStatusChange = async (status: string) => {
    if (effectiveSocketStatus === status || isOnCall) return;
    setMyPresence(status);
    setShowPresence(false);
    setProfileState(false);
  };

  const handleAddFunds = () => {
    navigate('/admin-settings/billing/purchase');
    setProfileState(false);
  };

  const { mutate: logoutMutate } = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      // Disconnect socket first to prevent any socket events from firing
      disconnectSocket();
      // Small delay to ensure socket cleanup completes before clearing user data
      setTimeout(() => {
        handleRemoveUser();
      }, 100);
    },
  });

  const logoutDevice = async () => {
    const payload = {
      type: 'single',
      device_securities: [user?.device_token],
      user_uuid: user?.uuid,
    };
    logoutMutate(payload);
  };
  return (
    <div className="flex flex-col gap-2 px-3  pb-2">
      <div className="flex flex-col gap-2 mt-2">
        <div className="flex gap-2 items-center justify-between edit-container">
          <div className="flex gap-2 text-gray-700 items-center text-sm w-full justify-center">
            <CustomAvatar
              name={fullName}
              size="80"
              extension={user?.user_info?.extension}
              image={user?.user_info?.profile}
              isActivityInfo={false}
            />
          </div>
        </div>
        <div className="flex gap-2 items-center justify-between edit-container">
          <div className="flex gap-2 text-gray-700 items-center text-sm">
            <Icon name="UserLine" className="w-4 h-4 " />
            <p className=" truncate max-w-50">{fullName}</p>
          </div>
        </div>
        <div className="flex gap-2 items-center text-gray-700 center text-sm">
          <Icon name="LetterLine" className="w-4 h-4 " />
          <span className="truncate max-w-50">{user?.user_info?.email || ''}</span>
        </div>
        <div className="flex gap-2 text-gray-700 items-center text-sm">
          <Icon name="Grid" className="w-4 h-4 " />
          <p className="truncate max-w-50">{user?.user_info?.extension}</p>
        </div>
        <div className="flex gap-2 items-center text-sm justify-between">
          <div className="flex gap-2 text-gray-700 items-center">
            <Icon name="PhoneLine" className="w-4 h-4 " />
            <p className="truncate max-w-50">
              {phone.startsWith('+') ? phone : phone ? `+${phone}` : ''}
            </p>
          </div>
        </div>
        <DropdownMenuSeparator />

        <Popover open={showPresence} onOpenChange={(val) => setShowPresence(val)}>
          <PopoverTrigger>
            <span className="cursor-pointer flex gap-2 items-center">
              <div>{statusImageLookup[effectiveSocketStatus] ?? statusImageLookup['online']}</div>
              {/* The label, not the stored value. This printed the raw
                  "online"/"busy" with a capitalize class, so the chip and the
                  menu directly below it named the same state differently.
                  On a call is shown alongside it rather than instead of it:
                  the declared state has not changed and comes back when the
                  call ends, so hiding it would misreport what is stored. */}
              <div className="text-sm text-gray-700">{presenceLabel}</div>
              {presenceNote && presenceNote !== presenceLabel ? (
                <span className="text-xs text-gray-500">· {presenceNote}</span>
              ) : null}
            </span>
          </PopoverTrigger>
          <PopoverContent className="p-1 flex flex-col gap-1" side="left" align="start">
            {presenceStatusArray.map((status) => {
              const isActive = effectiveSocketStatus === status?.value;
              return (
                <div
                  key={status.value}
                  title={isOnCall ? 'You cannot change this during a call' : status.description}
                  aria-disabled={isOnCall}
                  className={`flex items-center gap-2 w-full px-2 rounded-md ${
                    isOnCall
                      ? 'opacity-50 cursor-not-allowed'
                      : `cursor-pointer ${isActive ? 'bg-ucass-active-bg' : 'hover:bg-gray-200'}`
                  }`}
                  onClick={() => handleStatusChange(status.value)}
                >
                  <div className="w-4 h-4">{statusImageLookup[status.value]}</div>
                  <div className="p-2 ">
                    <div className="text-sm">{status.title}</div>
                    <div className="text-xs">{status.description}</div>
                  </div>
                </div>
              );
            })}
          </PopoverContent>
        </Popover>
      </div>

      <DropdownMenuSeparator />
      <div className="flex flex-col gap-2 mt-2">
        <div
          className="text-sm text-gray-700 cursor-pointer hover:text-primary"
          {...getRoutePrefetchHandlers('/admin-settings/account/basic-info')}
          onClick={() => {
            navigate('/admin-settings/account/basic-info');
            setProfileState(false);
          }}
        >
          My Profile
        </div>
        <div
          className="text-sm text-gray-700 cursor-pointer hover:text-primary"
          onClick={(val) => setProfileState(val ? 'changePassword' : null)}
        >
          Change Password
        </div>
        {features?.plan_features?.billing?.action?.view && (
          <div
            className="text-sm text-gray-700 cursor-pointer hover:text-primary"
            {...getRoutePrefetchHandlers('/admin-settings/billing/purchase')}
            onClick={handleAddFunds}
          >
            Add Funds
          </div>
        )}
        <button
          onClick={() => {
            logoutDevice();
          }}
          className="text-sm cursor-pointer text-red-700 flex justify-start"
        >
          Sign out
        </button>
        <DropdownMenuSeparator />
        <p className="text-xs text-gray-700 cursor-pointer text-right">v{packageJson.version}</p>
      </div>
    </div>
  );
};

export default AvatarContent;
