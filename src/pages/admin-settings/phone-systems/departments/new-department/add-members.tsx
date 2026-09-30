import { Icon } from '@/assets/icons/icon';
import CustomAvatar from '@/components/custom/custom-avatar';
import TableManager from '@/components/custom/table-manager';
import MemberKindBadge from '@/components/custom/member-kind-badge';
import { SettingCard } from '@/components/mcm/setting-card';
import { useQuery } from '@tanstack/react-query';
import { C12_AVAILABILITY_QUERY_KEY, describeC12Error, probeC12, readRooms } from '@/lib/c12-api';
import {
  addRoomMember,
  canRoomHoldRole,
  checkGroupManager,
  roomAsMember,
  roomsForPicker,
  ROOM_MEMBER_NOTE,
  type MemberEntry,
  type RoomDevice,
} from '@/lib/room-operators';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Input } from '@/components/ui/input';
import { forwardActionType } from '@/services/api';
import { useCallback, useState, useMemo, memo } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Search } from 'lucide-react';
import useDebounce from '@/hooks/use-debounce';
import { SearchLine } from '@/assets/icons';
import { canManage } from '@/lib/queue-members';
import MembershipRoleCell from '@/components/custom/membership-role-cell';
import { DEPARTMENT_WORDS } from '@/lib/group-words';

interface Member {
  first_name: string;
  last_name?: string;
  extension: string;
  email?: string;
  role: string;
  uuid: string;
  profile?: string;
  custom_role_data?: { name: string };
  role_data?: { name: string };
  value?: string;
  label?: string;
}

// Checkbox cell component with internal form subscription and logic
const MemberCheckboxCell = ({ memberData }: { memberData: Member }) => {
  const { control, setValue, clearErrors, getValues } = useFormContext();
  const members = useWatch({ control, name: 'members', defaultValue: [] });
  const isChecked =
    Array.isArray(members) && members.some((item: any) => item?.value === memberData?.extension);

  const handleCheckChange = useCallback(
    (checked: boolean) => {
      /* Read the list at click time, not from a value closed over at the last
         render — ticking a second person off a stale snapshot dropped the
         first. */
      const list: any[] = getValues('members') || [];
      if (checked) {
        const newValue = {
          label: memberData.last_name
            ? `${memberData.first_name} ${memberData.last_name}`
            : memberData.label || `${memberData.first_name}`,
          value: memberData.extension || memberData.value || '',
          email: memberData.email,
          profile: memberData.profile,
          role: memberData.custom_role_data?.name || memberData.role_data?.name || memberData.role,
          user_uuid: memberData.uuid,
        };

        // Check if member already exists to ensure uniqueness
        const memberExists = list.some(
          (member: any) =>
            member.value === newValue.value || member.user_uuid === newValue.user_uuid,
        );

        if (!memberExists) {
          setValue('members', [...list, newValue], { shouldValidate: true });
          clearErrors('members');
        }
      } else {
        const filteredMembers = list.filter((el: any) => el.value !== memberData.extension);
        setValue('members', filteredMembers, { shouldValidate: true });
        if (memberData.extension === getValues('manager')?.value) {
          setValue('manager', { value: '' });
          clearErrors('manager');
        }
      }
    },
    [memberData, setValue, clearErrors, getValues],
  );

  return (
    <div className="flex justify-center text-primary hover:text-primary/80 underline underline-offset-4 text-center">
      <Checkbox onCheckedChange={handleCheckChange} checked={isChecked} />
    </div>
  );
};

MemberCheckboxCell.displayName = 'MemberCheckboxCell';

// Manager radio cell component with internal form subscription and logic
const ManagerRadioCell = ({ memberData }: { memberData: Member }) => {
  const { control, setValue, clearErrors, getValues } = useFormContext();
  const members = useWatch({ control, name: 'members', defaultValue: [] });
  const manager = useWatch({ control, name: 'manager', defaultValue: { value: '' } });
  /* canManage reads custom_role_data first, then role_data, then role — a
     person shown as MANAGER via a custom role could not be picked before. */
  const isEnabled =
    Array.isArray(members) &&
    members.some((item: any) => item?.value === memberData?.extension) &&
    canManage(memberData);

  const handleManagerChange = useCallback(
    (value: string) => {
      if (!canManage(memberData)) return;

      if (value === 'true') {
        const list: any[] = getValues('members') || [];
        const managerVal = {
          value: memberData.extension || memberData.value || '',
          label: memberData.last_name
            ? `${memberData.first_name} ${memberData.last_name}`
            : memberData.label || `${memberData.first_name}`,
          email: memberData.email,
          profile: memberData.profile,
          role: memberData.custom_role_data?.name || memberData.role_data?.name || memberData.role,
          user_uuid: memberData.uuid,
        };
        const memberExists = list.some((m: any) => m.value === managerVal.value);
        const updatedMembers = memberExists ? [...list] : [...list, managerVal];

        setValue('manager', managerVal);
        setValue('members', updatedMembers, { shouldValidate: true });
        clearErrors('manager');
      }
    },
    [memberData, setValue, clearErrors, getValues],
  );

  return (
    <div className="flex justify-center">
      <RadioGroup onValueChange={handleManagerChange}>
        <RadioGroupItem
          value={'true'}
          disabled={!isEnabled}
          checked={manager?.value === memberData?.extension}
        />
      </RadioGroup>
    </div>
  );
};

ManagerRadioCell.displayName = 'ManagerRadioCell';

// Memoized name cell component
const MemberNameCell = memo(({ data }: { data: Member }) => {
  const fullName = `${data?.first_name}${data?.last_name ? ` ${data?.last_name}` : ''}`;
  return (
    <div className="flex items-center gap-2 w-full">
      <div className="flex ">
        <CustomAvatar
          name={fullName}
          showPresence
          extension={data?.extension}
          image={data?.profile}
        />
      </div>
      <div className="flex flex-col w-full">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col items-start">
            <p className="capitalize">{fullName}</p>
            <small className="text-primary text-[10px]">
              {data?.custom_role_data?.name || data?.role_data?.name || data?.role}
            </small>
          </div>
          <div className="flex items-center gap-1 text-gray-500">
            <Icon name="Grid" className="w-4 h-4" />
            <div>{data?.extension}</div>
          </div>
        </div>
        <p className="text-gray-500 flex justify-between">
          <div>{data?.email}</div>
        </p>
      </div>
    </div>
  );
});

MemberNameCell.displayName = 'MemberNameCell';

// The header of the column that says whether a row is a person or a handset.
const MEMBER_KIND_HEADER = 'Person or room';

// Said on the screen because this is where somebody would expect a room phone to work everywhere.
const ROOMS_NOT_IN_CONTACT_CENTRES =
  'A room phone can be in a department but not in a contact centre. A place on a '
  + 'contact centre roster needs a person with a sign-in and an e-mail address behind '
  + 'it, and a room phone has neither, so the server turns it away.';

/* Room phones offered beside the people, with the two things a room may never do. */
const RoomMembersCard = ({ siteUuid }: { siteUuid?: string }) => {
  const { control, setValue, clearErrors, getValues } = useFormContext();
  const members = useWatch({ control, name: 'members', defaultValue: [] });
  const [refusal, setRefusal] = useState('');

  // Asked once: this build meets servers that have the room routes and servers that do not.
  const availability = useQuery({
    queryKey: C12_AVAILABILITY_QUERY_KEY,
    queryFn: probeC12,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const hasRoomApi = availability.data?.present === true;

  const roomsQuery = useQuery({
    queryKey: ['c12Rooms', siteUuid || ''],
    queryFn: () => readRooms(siteUuid || null),
    enabled: hasRoomApi,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const rooms = useMemo(
    () => roomsForPicker((roomsQuery.data || []) as RoomDevice[], siteUuid || null),
    [roomsQuery.data, siteUuid],
  );

  const isOn = (entry: MemberEntry) =>
    Array.isArray(members) && members.some((item: any) => item?.value === entry.value);

  const toggle = (device: RoomDevice, next: boolean) => {
    const entry = roomAsMember(device);
    const list: any[] = getValues('members') || [];
    if (next) {
      setValue('members', addRoomMember(list as MemberEntry[], device), { shouldValidate: true });
      clearErrors('members');
    } else {
      setValue(
        'members',
        list.filter((item: any) => item?.value !== entry.value),
        { shouldValidate: true },
      );
    }
    setRefusal('');
  };

  // The screen refuses in the server's own words, so the two cannot drift apart.
  const refuseManager = (entry: MemberEntry) =>
    setRefusal(canRoomHoldRole(entry, 'MANAGER').message || '');

  if (!hasRoomApi || availability.isLoading || roomsQuery.isLoading) return null;

  return (
    <SettingCard
      title="Room phones"
      description="A handset that belongs to a place rather than a person - a meeting room, a phone on a warehouse wall. Tick one to make it ring with this department."
      note={ROOM_MEMBER_NOTE}
    >
      <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5">
        <p className="text-xs text-amber-900">{ROOMS_NOT_IN_CONTACT_CENTRES}</p>
      </div>

      {refusal ? (
        <div
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {refusal}
        </div>
      ) : null}

      {roomsQuery.isError ? (
        <p className="mt-3 text-xs text-gray-600">
          {describeC12Error(roomsQuery.error, 'The room phones could not be listed.')}
        </p>
      ) : rooms.length === 0 ? (
        <p className="mt-3 text-xs text-gray-600">No room phones at this location.</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full min-w-[26rem] text-xs text-gray-700">
            <thead className="bg-gray-50 text-gray-900/80">
              <tr>
                <th scope="col" className="px-2 py-2 text-center font-semibold">
                  Member
                </th>
                <th scope="col" className="px-2 py-2 text-center font-semibold">
                  Manager
                </th>
                <th scope="col" className="px-2 py-2 text-left font-semibold">
                  Name
                </th>
                <th scope="col" className="px-2 py-2 text-left font-semibold">
                  {MEMBER_KIND_HEADER}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {rooms.map((device) => {
                const entry = roomAsMember(device);
                const on = isOn(entry);
                const managerReason = checkGroupManager(entry).message || '';
                return (
                  <tr key={device.uuid}>
                    <td className="px-2 py-1 text-center">
                      <div
                        role="button"
                        tabIndex={0}
                        aria-pressed={on}
                        aria-label={
                          on
                            ? `Take ${entry.label} out of this department`
                            : `Make ${entry.label} ring with this department`
                        }
                        onClick={() => toggle(device, !on)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            toggle(device, !on);
                          }
                        }}
                        className="flex min-h-11 cursor-pointer items-center justify-center text-primary"
                      >
                        <Checkbox checked={on} className="pointer-events-none" tabIndex={-1} />
                      </div>
                    </td>
                    <td className="px-2 py-1 text-center">
                      <button
                        type="button"
                        aria-disabled="true"
                        title={managerReason}
                        aria-label={managerReason}
                        onClick={() => refuseManager(entry)}
                        className="inline-flex min-h-11 min-w-11 cursor-not-allowed items-center justify-center"
                      >
                        <span
                          aria-hidden="true"
                          className="inline-block h-4 w-4 rounded-full border border-gray-300 bg-gray-100"
                        />
                      </button>
                    </td>
                    <td className="px-2 py-1">
                      <p className="font-medium text-gray-900">{entry.label}</p>
                      <span className="text-gray-500">{entry.value}</span>
                    </td>
                    <td className="px-2 py-1">
                      <MemberKindBadge member={entry} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SettingCard>
  );
};

const SelectAllHeader = ({ currentMembers }: { currentMembers: Member[] }) => {
  const { control, setValue, clearErrors, getValues } = useFormContext();
  const members = useWatch({ control, name: 'members', defaultValue: [] });

  const isAllChecked = useMemo(() => {
    if (!currentMembers || currentMembers.length === 0) return false;
    return currentMembers.every((member) => members.some((m: any) => m.value === member.extension));
  }, [currentMembers, members]);

  const isIndeterminate = useMemo(() => {
    if (!currentMembers || currentMembers.length === 0) return false;
    const checkedCount = currentMembers.filter((member) =>
      members.some((m: any) => m.value === member.extension),
    ).length;
    return checkedCount > 0 && checkedCount < currentMembers.length;
  }, [currentMembers, members]);

  const handleSelectAllChange = useCallback(
    (checked: boolean) => {
      /* Read the list at click time, not from a render-time snapshot. */
      const list: any[] = getValues('members') || [];
      if (checked) {
        const newMembers = [...list];
        currentMembers.forEach((member) => {
          const extension = member.extension || member.value || '';
          if (!newMembers.some((m: any) => m.value === extension)) {
            newMembers.push({
              label: member.last_name
                ? `${member.first_name} ${member.last_name}`
                : member.label || `${member.first_name}`,
              value: extension,
              email: member.email,
              profile: member.profile,
              role: member.custom_role_data?.name || member.role_data?.name || member.role,
              user_uuid: member.uuid,
            });
          }
        });
        setValue('members', newMembers, { shouldValidate: true });
        clearErrors('members');
      } else {
        const currentExtensions = currentMembers.map((m) => m.extension);
        const filteredMembers = list.filter((m: any) => !currentExtensions.includes(m.value));
        setValue('members', filteredMembers, { shouldValidate: true });

        const manager = getValues('manager');
        if (manager && currentExtensions.includes(manager.value)) {
          setValue('manager', { value: '' });
          clearErrors('manager');
        }
      }
    },
    [currentMembers, setValue, clearErrors, getValues],
  );

  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-xs font-semibold text-gray-500">People</span>
      <div className="flex justify-center text-primary">
        <Checkbox
          checked={isAllChecked ? true : isIndeterminate ? 'indeterminate' : false}
          onCheckedChange={handleSelectAllChange}
        />
      </div>
    </div>
  );
};

/* `groupId` is this department's uuid while editing one, and empty while a new
   one is being created — a role cannot be written against a group the server
   does not have yet. */
const AddMembers = ({ groupId = '' }: { groupId?: string }) => {
  const {
    watch,
    formState: { errors },
  } = useFormContext();

  const siteWatch = watch('site');
  const [searchKey, setSearchKey] = useState('');
  const debouncedSearchKey = useDebounce(searchKey, 500);
  const [currentMembers, setCurrentMembers] = useState<Member[]>([]);

  const handleSuccess = useCallback((tbldata: any) => {
    const rows = tbldata?.data?.data?.result?.rows || [];
    setCurrentMembers(rows);
  }, []);

  const columns = useMemo(
    () => [
      {
        header: () => <SelectAllHeader currentMembers={currentMembers} />,
        accessorKey: 'createdAt',
        cell: ({ row }: any) => <MemberCheckboxCell memberData={row?.original} />,
        meta: {
          textAlign: 'center',
        },
      },
      {
        header: 'Manager',
        accessorKey: 'updatedAt',
        cell: ({ row }: any) => <ManagerRadioCell memberData={row?.original} />,
        meta: {
          textAlign: 'center',
        },
      },
      {
        header: 'Name',
        accessorKey: 'first_name',
        cell: ({ row }: any) => <MemberNameCell data={row?.original} />,
      },
      {
        /* C1's second axis. Supervisor is NOT offered here — a department has
           no calls to watch, so the word means nothing on it (C6). A
           department's id is a uuid, which is the shape the server's
           membership endpoint demands for this group type. */
        header: `Role in this ${DEPARTMENT_WORDS.lower}`,
        id: 'membership_role',
        accessorKey: 'membership_role',
        cell: ({ row }: any) => (
          <MembershipRoleCell
            groupType="department"
            groupId={groupId}
            memberValue={row?.original?.extension || row?.original?.value || ''}
            userUuid={row?.original?.uuid || ''}
            personName={`${row?.original?.first_name || ''} ${row?.original?.last_name || ''}`.trim()}
          />
        ),
      },
      {
        // Both can be members and both ring; only one of them has somebody behind it.
        header: MEMBER_KIND_HEADER,
        id: 'member_kind',
        accessorKey: 'member_kind',
        cell: ({ row }: any) => <MemberKindBadge member={row?.original} />,
      },
    ],
    [currentMembers, groupId],
  );

  return (
    <section className="flex h-full min-h-0 w-full flex-col overflow-x-auto overflow-y-hidden">
      <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto">
        {Object?.keys(errors)?.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {errors?.members && (
              <p className="text-red-500 text-sm">
                {typeof errors?.members?.message === 'string' ? errors.members.message : null}
              </p>
            )}
            {errors?.manager && (
              <p className="text-red-500 text-sm">
                {errors.manager &&
                  'value' in errors.manager &&
                  typeof errors.manager.value?.message === 'string' && (
                    <p className="text-red-500 text-sm">{errors.manager.value.message}</p>
                  )}
              </p>
            )}
          </div>
        )}

        <div className="shrink-0">
          <RoomMembersCard siteUuid={siteWatch?.value} />
        </div>

        {/* Search Input */}
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            type="text"
            placeholder="Search by name, email, or extension..."
            value={searchKey}
            Icon={<SearchLine className=" text-gray-700" />}
            IconPosition="left-0 pl-2 inset-y-0"
            onChange={(e) => {
              const value = e.target.value;
              if (value.startsWith(' ')) return;
              setSearchKey(e.target.value);
            }}
            className="pl-10 h-9 text-sm"
          />
        </div>

        {/* <div className="w-full flex flex-col gap-2"> */}
        <div className="min-h-0 flex-1">
          <TableManager
            {...{
              emptyTablePlaceholder: 'Nobody to add',
              descriptionEmptyTable: 'There is nobody available to put in this department yet.',
              fetcherKey: 'forwardActionType',
              fetcherFn: forwardActionType,
              columns,
              tableMaxHeight: '100%',
              onSuccess: handleSuccess,
              extraParams: {
                site_uuid: siteWatch?.value,
                type: 'EXTENSION',
                search: debouncedSearchKey,
              },
            }}
          />
        </div>
        {/* </div> */}
      </div>
    </section>
  );
};

export default AddMembers;
