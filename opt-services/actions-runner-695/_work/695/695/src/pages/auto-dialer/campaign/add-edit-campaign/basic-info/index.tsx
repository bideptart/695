import CustomSelect from '@/components/custom/custom-select';
import { numberHolder } from '@/lib/campaign-number-holder';
import { isFaxLine } from '@/lib/number-labels';
import UploadContacts from '@/pages/leads/upload-contacts.tsx';
import { DIALER_TYPE, isCampaignLocked, leadEditLock } from '../consts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { FC, useMemo , useState } from 'react';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { useFormContext } from 'react-hook-form';
import { getBelongsToIcons } from '@/pages/integration/constant';
import { useOrganization } from '@/hooks/use-organisation';
const LeadGroupOptionView = ({ option, context }: any) => {
  const isMenu = context === 'menu';
  if (!isMenu) {
    return <span className="truncate">{option?.label}</span>;
  }
  return (
    <div className="flex w-full items-center justify-between pr-1 text-[13px]">
      <span className="truncate">{option?.label}</span>
      <span className="text-xs text-gray-500 font-normal whitespace-nowrap pl-4">
        {option?.leadCount ?? 0} leads
      </span>
    </div>
  );
};

const BasicInformation: FC<any> = ({
  dataSiteList,
  groupList,
  inventoryNumberList,
  campaignStatus,
  campaignRows = [],
  ownCampaign = {},
}) => {
  const {
    register,
    formState: { errors },
    watch,
    setValue,
  } = useFormContext();
  const selectedGroupIds = watch('groupId');
  const rotateCallerId = Boolean(watch('rotateCallerId'));
  const [uploadOpen, setUploadOpen] = useState(false);
  const isInbound = watch('dialMethod') === DIALER_TYPE.INBOUND;
  /* Whether this campaign's leads and outgoing number can still be changed,
     and the sentence to show when they cannot. A paused campaign is open: it
     used to be locked the moment a campaign had ever started, which left the
     owner looking at a dead Leads box with no explanation.
     src/lib/campaign-edit-locks.ts */
  const leadLock = leadEditLock(campaignStatus, watch('dialMethod'));
  const callerIdOptions = useMemo(
    () =>
      /* A fax line makes no calls, so it is not a caller ID a campaign can
         dial from. Filtered here and not where the list is fetched: the same
         list is read elsewhere to look a campaign's own number up. */
      (inventoryNumberList || []).filter((item: unknown) => !isFaxLine(item)).map(
        (item: { did_number: string; uuid: string; User?: any }) => {
          const number = item?.did_number?.startsWith('+')
            ? item?.did_number
            : `+${item?.did_number}`;
          const owner = item?.User?.first_name
            ? `${item.User.first_name}${item.User.last_name ? ` ${item.User.last_name}` : ''}`
            : '';
          /* A number another running campaign sends to its team cannot be
             the number customers call for this one (src/lib/campaign-number-holder.ts). */
          const holder = numberHolder(item, campaignRows, ownCampaign);
          const held = Boolean(holder?.running) && isInbound;
          return {
            label: held
              ? `${number} · in use by ${holder?.name}`
              : holder
                ? `${number} · calls go to ${holder.name}${holder.running ? '' : ' (paused)'}`
                : owner
                  ? `${number} · assigned to ${owner}`
                  : number,
            value: item?.did_number,
            isDisabled: held,
          };
        },
      ),
    [inventoryNumberList, campaignRows, ownCampaign?.campaignId, ownCampaign?.queueUuid, isInbound],
  );
  const { mainSiteInfo } = useOrganization();
  const belongsToIcons = getBelongsToIcons(mainSiteInfo);
  const leadGroupOptions = useMemo(() => {
    if (!groupList?.length) return [];

    return groupList
      ?.filter((item: any) => String(item?.generatedBy || '').toUpperCase() !== 'SYSTEM')
      ?.map((item: any) => {
        const groupName = item?.groupName || item?.name || '';
        // const iconUrl = belongsToIcons[groupName.toUpperCase()] || belongsToIcons['DEFAULT'] || '';
        return {
          label: groupName,
          value: item?._id,
          leadCount: item?.leadCount ?? 0,
          // iconUrl,
          // // icon: iconUrl ? (
          // //   <img
          // //     src={iconUrl}
          // //     alt={groupName || 'Group'}
          // //     className="w-4 h-4 rounded-full object-contain"
          // //   />
          // // ) : null,
        };
      });
  }, [groupList, belongsToIcons]);

  const selectedLeadGroups = useMemo(() => {
    if (!Array.isArray(selectedGroupIds)) return selectedGroupIds;

    return selectedGroupIds?.map((selectedGroup: any) => {
      const matchedOption = leadGroupOptions?.find(
        (option: any) => String(option?.value || '') === String(selectedGroup?.value || ''),
      );
      if (matchedOption) return matchedOption;

      const groupName = selectedGroup?.label || '';
      const iconUrl = belongsToIcons[groupName.toUpperCase()] || belongsToIcons['DEFAULT'] || '';
      return {
        ...selectedGroup,
        iconUrl,
        icon: iconUrl ? (
          <img
            src={iconUrl}
            alt={groupName || 'Group'}
            className="w-4 h-4 rounded-full object-contain"
          />
        ) : null,
      };
    });
  }, [selectedGroupIds, leadGroupOptions, belongsToIcons]);

  return (
    <div className="mcm-cw-body mcm-cw-body--campaign flex lg:h-[calc(100vh_-_22.5rem)] flex-col gap-6 overflow-auto pr-1">
      <div className="mcm-cw-card mcm-cw-row flex w-full flex-col gap-6 md:flex-row">
        <div className="flex flex-col gap-1.5 w-full">
          <Input
            label="Name"
            placeholder="Enter campaign name"
            {...register('name')}
            error={(errors as any)?.name?.message}
            maxLength={50}
          />
        </div>
        <div className="flex flex-col gap-1.5 w-full">
          <CustomSelect
            label={'Site'}
            placeholder="Select Option"
            isDisabled={isCampaignLocked(campaignStatus, watch('dialMethod'))}
            options={dataSiteList?.map((site: { name: string; uuid: string }) => ({
              label: site?.name,
              value: site?.uuid,
            }))}
            handleChange={(e: ISELECTVALUE | null) => {
              setValue(`siteId`, e || { label: '', value: '' }, { shouldValidate: true });
            }}
            value={watch('siteId')}
            error={(errors as any)?.siteId?.value?.message}
            menuPlacement="auto"
          />
        </div>
      </div>
      <div className="mcm-cw-card mcm-cw-row flex w-full flex-col gap-6 md:flex-row">
        <div className="flex flex-col gap-1.5 w-full">
          {/* One outgoing number by default: the customer recognises it and
              every callback lands on one rule. Rotation between several
              numbers is a deliberate switch, for local presence, and the
              dialer then prefers the number sharing the lead's area code.
              Numbers assigned to a person are listed too, marked as such,
              rather than hidden - a small company may have every number
              assigned and would otherwise see an empty list. */}
          <CustomSelect
            placeholder="Select Option"
            label={isInbound ? 'Number customers call' : rotateCallerId ? 'Outgoing numbers (local presence pool)' : 'Outgoing number'}
            isDisabled={leadLock.locked}
            options={callerIdOptions}
            handleChange={(e: any) => {
              const next = Array.isArray(e) ? e : e ? [e] : [];
              setValue('callerId', next, { shouldValidate: true });
            }}
            inputClass="team_chat"
            value={rotateCallerId ? watch('callerId') : (watch('callerId') || [])[0] || null}
            isMulti={rotateCallerId}
            error={(errors as any)?.callerId?.message}
            menuPlacement="auto"
          />
          <div className="mcm-cw-inline-toggle flex items-center gap-2 pt-1">
            <Switch
              disabled={leadLock.locked}
              checked={rotateCallerId}
              onCheckedChange={(checked) => {
                setValue('rotateCallerId', checked, { shouldDirty: true });
                if (!checked) {
                  const first = (watch('callerId') || [])[0];
                  setValue('callerId', first ? [first] : [], { shouldValidate: true });
                }
              }}
            />
            <p className="text-sm text-gray-700">
              Rotate between several numbers (local presence: the number sharing the lead's area
              code is used when there is one)
            </p>
          </div>
          {/* An inbound campaign has no leads column, so its locked number
              gets the explanation here instead of nowhere. */}
          {leadLock.locked && isInbound ? (
            <p className="mcm-cw-alert rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-800">
              {leadLock.reason}
            </p>
          ) : null}
        </div>
        {isInbound ? (
          <div className="mcm-cw-aside flex flex-col gap-1.5 w-full justify-center">
            <p className="text-sm text-gray-700">
              An inbound campaign dials nobody. Calls to the number above go to the team you pick on the next
              step; leads are not needed.
            </p>
            <p className="text-xs text-gray-500">
              When someone on the team calls a customer back from the dialpad while joined to this campaign, the
              dialpad shows this number as the caller ID, so the customer sees the same number they rang.
            </p>
          </div>
        ) : (
        <div className="flex flex-col gap-1.5 w-full">
          <CustomSelect
            placeholder="Select Option"
            label={'Leads'}
            isDisabled={leadLock.locked}
            options={leadGroupOptions}
            handleChange={(e: ISELECTVALUE | null) => {
              setValue('groupId', e, { shouldValidate: true });
            }}
            value={selectedLeadGroups}
            isMulti={true}
            inputClass="team_chat"
            error={(errors as any)?.groupId?.message}
            menuPlacement="auto"
            FormatOptionLabel={LeadGroupOptionView}
          />
          {/* A dead control has to say why it is dead. */}
          {leadLock.locked ? (
            <p
              className="mcm-cw-alert rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-800"
              data-testid="lead-edit-locked"
            >
              {leadLock.reason}
            </p>
          ) : null}
          <div className="mcm-cw-upload-row flex items-center justify-between gap-2">
            <p className="text-xs text-gray-500">No list yet? Upload a file with a phone column and it becomes a list here.</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="shadow-none whitespace-nowrap"
              disabled={leadLock.locked}
              onClick={() => setUploadOpen(true)}
            >
              Upload a list
            </Button>
          </div>
          <UploadContacts
            drawerState={uploadOpen}
            setDrawerState={(val: boolean) => setUploadOpen(val)}
            contactType="LEAD"
            onUploaded={(group) => {
              if (!group?.value) return;
              const current = watch('groupId') || [];
              if (!current.some((g: any) => g?.value === group.value)) {
                setValue('groupId', [...current, group], { shouldValidate: true });
              }
            }}
          />
        </div>
        )}
      </div>
      <div className="mcm-cw-card mcm-cw-row flex w-full flex-col gap-6 md:flex-row">
        <div className="flex flex-col gap-1.5 w-full">
          <Input
            label="Description"
            placeholder="Enter campaign description"
            {...register('description')}
            error={(errors as any)?.description?.message}
            maxLength={501}
          />
        </div>
        <div className="flex flex-col gap-1.5 w-full"></div>
      </div>
    </div>
  );
};

export default BasicInformation;
