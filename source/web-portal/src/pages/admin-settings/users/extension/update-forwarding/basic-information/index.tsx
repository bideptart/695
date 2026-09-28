import CustomSelect from '@/components/custom/custom-select';
import { Input } from '@/components/ui/input';
import { useGetSite } from '@/hooks/common';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { Label } from '@/components/ui/label';

import { useFormContext } from 'react-hook-form';
import PhoneInput from 'react-phone-input-2';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FC } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getTemplateList } from '@/services/api';
const BasicInformation: FC<any> = ({
  isChooseTemplate = true,
  chooseTemplate,
  setChooseTemplate,
  isSiteDisabled = false,
  customClass = 'xxl:max-h-[calc(100vh-450px)] xxl:h-[calc(100vh_-_21rem)]',
}) => {
  const { data: dataSiteList = [], isLoading } = useGetSite();

  const { data: templatesList = [] } = useQuery({
    queryKey: ['templateListQuery'],
    queryFn: () => getTemplateList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: isChooseTemplate,
  });
  const {
    register,
    formState: { errors },
    watch,
    setValue,
    clearErrors,
  } = useFormContext();

  const handleTemplateChange = (e: ISELECTVALUE | null) => {
    const tempIndex = templatesList.findIndex((item: { uuid: string }) => item.uuid === e?.value);
    if (tempIndex != -1) {
      setChooseTemplate((prev: typeof chooseTemplate) => ({
        ...prev,
        selectedTemplate: templatesList[tempIndex],
      }));
      clearErrors('basic.selectedTemplate');
    }
  };

  return (
    <div className={`flex flex-col gap-6 overflow-y-auto pr-1 pt-2 ${customClass}`}>
      <div className="flex flex-col sm:flex-row w-full gap-6">
        <div className="flex flex-col gap-1.5 w-full">
          <Input
            label="First Name"
            placeholder="Enter first name"
            {...register('basic.first_name')}
            error={(errors.basic as any)?.first_name?.message}
            maxLength={50}
          />
        </div>
        <div className="flex flex-col gap-1.5 w-full">
          <Input
            label="Last Name"
            placeholder="Enter last name"
            {...register('basic.last_name')}
            error={(errors.basic as any)?.last_name?.message}
            maxLength={50}
          />
        </div>
      </div>

      <div className="flex flex-col sm:flex-row w-full gap-6">
        <div className="flex flex-col gap-1.5 w-full">
          <Label>Site</Label>
          <CustomSelect
            options={dataSiteList.map((site: { name: string; uuid: string }) => ({
              label: site?.name,
              value: site?.uuid,
            }))}
            handleChange={(e: ISELECTVALUE | null) => {
              if (!isSiteDisabled) setValue(`basic.site`, e || { label: '', value: '' });
            }}
            value={watch('basic.site')}
            isLoading={isLoading}
            isDisabled={isSiteDisabled}
          />
        </div>
        <div className="flex flex-col gap-1.5 w-full">
          <Label>Extension</Label>
          <Input
            placeholder="Enter extesnion"
            type="number"
            disabled
            value={watch('basic.extension')}
          />
        </div>
      </div>
      <div className="flex flex-col sm:flex-row w-full gap-6">
        <div className="flex flex-col gap-1.5 w-full">
          <Label>Phone</Label>
          <PhoneInput country={'us'} value={watch(`basic.phone`)} disabled />
        </div>
        <div className="flex flex-col gap-1.5 w-full">
          <Label>Email</Label>
          <Input placeholder="Enter email" disabled value={watch('basic.email')} />
        </div>
      </div>

      {isChooseTemplate && (
        <div className="flex flex-col gap-2 w-full pt-2">
          <p className="text-gray-900 text-sm"> Do you want to use existing template ?</p>
          <div className="flex min-h-10 flex-col gap-4 sm:flex-row sm:items-center">
            <div className="flex w-full sm:w-1/2">
              <RadioGroup
                className="flex flex-wrap items-center gap-4 sm:gap-5"
                value={chooseTemplate?.isChooseTemplate}
                onValueChange={(value) => {
                  setChooseTemplate((prev: any) => ({
                    ...prev,
                    isChooseTemplate: value,
                    selectedTemplate: null,
                  }));
                  clearErrors('basic.selectedTemplate');
                }}
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="Yes" id="yes" className="cursor-pointer" />
                  <Label htmlFor="yes" className="cursor-pointer">
                    Yes
                  </Label>
                </div>

                <div className="flex items-center gap-2">
                  <RadioGroupItem value="No" id="no" className="cursor-pointer" />
                  <Label htmlFor="no" className="cursor-pointer">
                    No
                  </Label>
                </div>
              </RadioGroup>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-1/2 sm:pl-6">
              <div className="w-full sm:w-60">
                {chooseTemplate?.isChooseTemplate === 'Yes' && (
                  <CustomSelect
                    options={templatesList.map((site: { name: string; uuid: string }) => ({
                      label: site?.name,
                      value: site?.uuid,
                    }))}
                    handleChange={(e: ISELECTVALUE | null) => {
                      handleTemplateChange(e);
                    }}
                    value={{
                      label: chooseTemplate?.selectedTemplate?.name || '',
                      value: chooseTemplate?.selectedTemplate?.uuid || '',
                    }}
                    error={(errors.basic as any)?.selectedTemplate?.message}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BasicInformation;
