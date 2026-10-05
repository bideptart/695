import CustomSelect from '@/components/custom/custom-select';
import Loader from '@/components/custom/loader';
import TableManager from '@/components/custom/table-manager';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { featuresLookUp, featuresObj } from '@/pages/admin-settings/numbers/all-numbers/constants';
import { didRegionList, getAvailableDid, getDidGroup, getDidPrefixes } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import NotFound from '@/assets/images/not-found-img.svg';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { useEffect, useState } from 'react';
import { formatDid, isNanpa, type Entitlement } from './number-helpers';

/* Numbers shown at a time; "Show more" pages through what the carrier sent. */
const NUMBERS_PAGE = 10;

const AssignItem = ({
  field,
  index,
  countryOptions,
  formInstance,
  groupTypes = [],
  entitlement,
  assigned = false,
}: {
  field: any;
  index: number;
  countryOptions: Array<{ label: string; value: string }>;
  formInstance: any;
  groupTypes?: Array<{ id: string; name: string }>;
  entitlement?: Entitlement | null;
  assigned?: boolean;
}) => {
  const {
    setValue,
    watch,
    formState: { errors },
  } = formInstance;

  const { first_name, last_name, extension } = field;
  /* As typed: names were run through capitalizeFirstLetter, which lowercased
     everything after the first letter ("Katherine johnson", "Mcdonald"). */
  const name = `${first_name || ''} ${last_name || ''}`.trim();

  const [watchCountry, watchState, watchCity, watchGroupId, watchDidNumber, watchGroupType] = watch([
    `users.[${index}].country`,
    `users.[${index}].state`,
    `users.[${index}].city`,
    `users.[${index}].groupId`,
    `users.[${index}].did_number`,
    `users.[${index}].groupType`,
  ]);
  const countryIso = watchCountry?.value;
  const nanpa = isNanpa(countryIso);
  const typeOptions = groupTypes.map((type) => ({ label: type.name, value: String(type.id) }));

  /* Local numbers unless somebody picks another type. */
  useEffect(() => {
    if (watchGroupType?.value || !typeOptions.length) return;
    const local = typeOptions.find((type) => /^local$/i.test(type.label));
    if (local) setValue(`users.[${index}].groupType`, local);
  }, [typeOptions.length]);
  const groupTypeIds = watchGroupType?.value ? [watchGroupType.value] : [];

  const selectedDidNumbers = watch('users')?.map((v: any) => v?.did_number?.value);
  const [shown, setShown] = useState(NUMBERS_PAGE);

  const { data: dataStateList, isLoading: isLoadingStateList } = useQuery({
    queryKey: ['regionList', countryIso],
    queryFn: () => didRegionList({ country_iso: countryIso }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled: !!countryIso,
  });

  const { data: areaCodeData, isLoading: areaCodeLoading } = useQuery({
    queryKey: ['cityListAllNumbers', countryIso, watchState?.value],
    queryFn: () =>
      getDidPrefixes({
        country_iso: countryIso,
        region_id: watchState?.value,
      }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled: !!(countryIso && watchState?.value && nanpa),
  });

  const { data: didAvailableData, isFetching: didAvailableLoading } = useQuery({
    queryKey: ['getAvailableDid', countryIso, watchState?.value, watchGroupId?.value, index],
    queryFn: () =>
      getAvailableDid({
        country_iso: countryIso,
        region_id: watchState?.value,
        group_type_id: groupTypeIds,
        group_id: watchGroupId?.value,
      }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled: !!(countryIso && watchGroupId?.value),
  });

  useEffect(() => setShown(NUMBERS_PAGE), [watchGroupId?.value]);

  const clearFrom = (level: 'state' | 'city' | 'group') => {
    if (level === 'state') setValue(`users.[${index}].state`, { label: 'Select State', value: '' });
    if (level === 'state' || level === 'city') setValue(`users.[${index}].city`, { label: 'Select Area Code', value: '' });
    setValue(`users.[${index}].groupId`, { label: '', value: '', sku_id: '' });
    setValue(`users.[${index}].did_number`, { label: 'Select DID Number', value: '' });
  };

  const columns = [
    {
      header: 'Select',
      accessorKey: 'prefix',
      cell: ({ row: { original } = {} }: any) => {
        const radioValue = {
          name: original?.prefix,
          area: original?.area_name,
          value: original?.id,
          sku_id: original?.sku_id,
        };
        return (
          <div className=" flex justify-center items-center w-full">
            <RadioGroup
              value={JSON.stringify(watchGroupId)}
              onValueChange={(val) => {
                const parsed = JSON.parse(val);
                setValue(`users.[${index}].groupId`, parsed, { shouldValidate: true });
                setValue(`users.[${index}].did_number`, { label: 'Select Did Number', value: '' });
              }}
            >
              <div className="flex items-center justify-center">
                <RadioGroupItem
                  value={JSON.stringify(radioValue)}
                  aria-label={`${original?.area_name || ''} ${original?.prefix || ''}`.trim()}
                  className="peer cursor-pointer  "
                />
              </div>
            </RadioGroup>
          </div>
        );
      },
      meta: {
        textAlign: 'center',
      },
    },
    {
      header: 'Prefix',
      accessorKey: 'prefix',
      cell: ({ row }: any) => {
        const elem = row?.original;
        return (
          <div>
            {elem?.area_name} ({elem?.prefix})
          </div>
        );
      },
    },

    {
      header: 'Features',
      accessorKey: 'features',
      cell: ({ getValue }: any) => {
        const features = getValue();
        return (
          <div className="flex justify-center items-center gap-2 px-4">
            {features?.map((v: any) => {
              if (!featuresLookUp[v]) return;
              return (
                <CustomTooltip key={v} text={featuresObj[v]} side="top">
                  <img src={featuresLookUp[v]} alt={`${featuresLookUp[v]}`} width={24} height={24} />
                </CustomTooltip>
              );
            })}
          </div>
        );
      },
      meta: {
        textAlign: 'center',
      },
    },
    {
      header: 'Is Registration',
      accessorKey: 'needs_registration',
      cell: ({ getValue }: any) => {
        return <div>{getValue() ? 'Yes' : 'No'}</div>;
      },
    },
  ];

  /* Area code only narrows North American numbers; elsewhere the state is enough. */
  const isShowTable = countryIso && watchState?.value && (!nanpa || watchCity?.value);
  const cityError = errors?.users?.[index]?.city?.message || errors?.users?.[index]?.city?.value?.message;
  const available: any[] = didAvailableData || [];

  return (
    <div className="w-full ">
      <div
        key={`${extension}`}
        className="w-full flex flex-col gap-4 mt-3 bg-ucass-primary-200/40 p-3 rounded-xl"
        data-testid="assign-item"
      >
        <div className="w-full flex flex-wrap items-center gap-x-2 gap-y-1">
          <Label>{'Name'}:</Label>
          <Label className="font-light" data-testid="assign-item-name">
            {name}
            {extension ? ` (${extension})` : ''}
          </Label>
          {assigned ? <span className="text-xs font-medium text-green-700">Number assigned</span> : null}
        </div>
        {/* What buying here uses up: the seat's included number. */}
        <p className="text-xs text-gray-600" data-testid="included-number-note">
          {!entitlement
            ? "Uses this seat's included number."
            : entitlement.remaining > 0
              ? `Uses this seat's included number (${entitlement.remaining} left).`
              : 'This seat has no included number left, so the server will refuse a new one. Pick one of your own numbers instead.'}
        </p>
        <div className="w-full flex flex-col gap-4">
          <CustomSelect
            label="Country"
            options={countryOptions}
            handleChange={(data) => {
              setValue(
                `users.[${index}].country`,
                {
                  label: data?.label,
                  value: data?.value,
                },
                { shouldValidate: true },
              );
              clearFrom('state');
            }}
            value={watchCountry}
            placeholder="Select Country"
            error={errors?.users?.[index]?.country?.value?.message}
          />

          {typeOptions.length ? (
            <CustomSelect
              label="Number type"
              options={typeOptions}
              handleChange={(data) => {
                setValue(`users.[${index}].groupType`, data ? { label: data.label, value: data.value } : null);
                clearFrom('group');
              }}
              value={watchGroupType}
              placeholder="Any type"
            />
          ) : null}

          <CustomSelect
            label={'State'}
            options={dataStateList?.map((item: any) => ({
              label: item?.name,
              value: item?.id,
            }))}
            handleChange={(data) => {
              setValue(
                `users.[${index}].state`,
                {
                  label: data?.label,
                  value: data?.value,
                },
                { shouldValidate: true },
              );
              clearFrom('city');
            }}
            value={watchState}
            placeholder={'Select State'}
            error={errors?.users?.[index]?.state?.value?.message}
            isLoading={isLoadingStateList}
            isDisabled={!countryIso}
          />

          {nanpa ? (
            <CustomSelect
              label={'Area Code'}
              options={areaCodeData?.map((v: any) => ({
                label: v?.npanxx,
                value: v?.id,
              }))}
              handleChange={(data) => {
                setValue(
                  `users.[${index}].city`,
                  {
                    label: data?.label,
                    value: data?.value,
                  },
                  { shouldValidate: true },
                );
                clearFrom('group');
              }}
              value={watchCity}
              placeholder="Select Area Code"
              error={cityError}
              isLoading={areaCodeLoading}
              isDisabled={!watchState?.value}
            />
          ) : null}

          <section className="w-full relative">
            <div className="flex gap-3 w-full mb-2">
              <div className="w-3/4 relative flex flex-col gap-2">
                {isShowTable && errors?.users?.[index]?.groupId?.value?.message ? (
                  <div className="text-red-500 font-medium text-xs">
                    {errors?.users?.[index]?.groupId?.value?.message}
                  </div>
                ) : (
                  <div></div>
                )}
              </div>
              <div className="w-1/4 flex flex-col gap-2">
                {watchGroupId?.value && errors?.users?.[index]?.did_number?.value?.message ? (
                  <div className="text-red-500 font-medium text-xs">
                    {errors?.users?.[index]?.did_number?.value?.message}
                  </div>
                ) : (
                  <div></div>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-3 w-full">
              {isShowTable ? (
                <div className="w-full relative">
                  <TableManager
                    {...{
                      fetcherKey: [
                        'getDidGroup',
                        countryIso,
                        watchState?.value,
                        watchCity?.value,
                        groupTypeIds.join(','),
                      ],
                      fetcherFn: () =>
                        getDidGroup({
                          country_iso: countryIso,
                          group_type_id: groupTypeIds,
                          region_id: watchState?.value,
                          ...(nanpa ? { nanpa_prefix_id: watchCity?.value } : {}),
                        }),
                      enabled: Boolean(isShowTable),
                      columns,
                      showPagination: false,
                      customClass: 'max-h-52 min-h-32',
                      imageSize: 'w-28 min-w-28',
                      loaderTableClass: 'min-h-32',
                    }}
                  />
                </div>
              ) : null}

              <div className="w-full flex ">
                {watchGroupId?.value && (
                  <div className="flex flex-wrap  w-full gap-5">
                    {didAvailableLoading ? (
                      <div className="bg-white border border-gray-200 rounded-xl p-3 gap-3 flex flex-col items-center">
                        <Loader variant="blue" />
                      </div>
                    ) : available.length > 0 ? (
                      <div className="bg-white border border-gray-200 rounded-xl p-3 gap-3 flex flex-col w-full">
                        <div className="pb-1 flex items-center justify-between gap-2 px-3">
                          <h6 className="flex gap-2 text-sm font-semibold">Available numbers</h6>
                          <span className="text-xs text-gray-500">
                            {Math.min(shown, available.length)} of {available.length}
                          </span>
                        </div>
                        <RadioGroup
                          value={watchDidNumber?.value}
                          onValueChange={(value) => {
                            const selected = available.find((d: any) => d.id === value);
                            if (selected) {
                              setValue(
                                `users.[${index}].did_number`,
                                {
                                  label: selected?.number,
                                  value: selected?.id,
                                },
                                { shouldValidate: true },
                              );
                            }
                          }}
                          className="flex flex-wrap gap-3 w-full"
                        >
                          {available.slice(0, shown).map((item: any) => {
                            const didNumber = item?.number;
                            const didId = item?.id;

                            return (
                              <div
                                className="flex items-center space-x-2 min-w-[170px]"
                                key={`${didId}-${didNumber}`}
                              >
                                <RadioGroupItem
                                  value={didId}
                                  id={`did-${index}-${didId}`}
                                  disabled={selectedDidNumbers.includes(didId) && watchDidNumber?.value !== didId}
                                />
                                <Label className="text-sm tabular-nums" htmlFor={`did-${index}-${didId}`}>
                                  {formatDid(didNumber)}
                                </Label>
                              </div>
                            );
                          })}
                        </RadioGroup>
                        {shown < available.length ? (
                          <button
                            type="button"
                            className="btn ghost self-start text-sm"
                            onClick={() => setShown((current) => current + NUMBERS_PAGE)}
                          >
                            Show more numbers
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <div className="w-full">
                        <div className="bg-white border border-gray-200 rounded-xl p-3 gap-3 flex flex-col items-center">
                          <div className="pb-1 flex flex-col gap-1.5 px-3">
                            <img src={NotFound} alt="BusyImage" className="w-20 min-w-20" />
                            <p className="text-sm text-center font-medium text-gray-700">No numbers found</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default AssignItem;
