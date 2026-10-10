import { handleAlert } from '@/lib/utils';
import { uploadDncCampaign } from '@/services/api';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FC } from 'react';
import { Controller, useForm } from 'react-hook-form';
import * as yup from 'yup';
import countriesData from '@/assets/json/countries.json';
import CustomSelect from '@/components/custom/custom-select';

import sampleCSVFIle from '@/assets/json/sampleCSVFIle.csv?raw';
import { Download, Upload, UploadIcon } from 'lucide-react';

import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Btn, Modal } from '../shared/cx';
import './dnc.css';

/* "Upload" on the Do-not-call page: a CSV or Excel file of numbers, sent to
   campaign-api POST /campaign/dnc/upload. The server checks the headers
   (name, email, phone) at once and then works through the rows in the
   background, so the success message is the server's own ("under process"),
   not a promise that every row went in. */

const ALLOWED_FILE_TYPES = [
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

const UploadDnc: FC<{ drawerState: boolean; setDrawerState: (state: boolean) => void }> = ({
  setDrawerState,
  drawerState,
}) => {
  const queryClient: any = useQueryClient();
  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<any>({
    resolver: yupResolver(
      yup.object().shape({
        file: yup.mixed().required('File is required'),
        countryCode: yup.object().required('Country is required'),
      }),
    ),
    mode: 'all',
  });

  const close = () => setDrawerState(false);

  const { mutate: mutateAddGroup, isPending } = useMutation({
    mutationFn: uploadDncCampaign,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({
          text: data?.data?.message || 'The file is being added to do-not-call.',
          type: 'success',
        });
        queryClient.invalidateQueries({ queryKey: ['getPersonalDncList'] });
        setValue('file', '');
        setValue('countryCode', '');
        setDrawerState(false);
      }
    },
  });

  const onSubmit = (data: any) => {
    const countryPrefix = data?.countryCode?.prefix?.split('-')?.[0] || '';
    const payload = {
      file: data.file,
      ...(countryPrefix && {
        countryPrefix: countryPrefix?.startsWith('+') ? countryPrefix : `+${countryPrefix}`,
      }),
      ...(typeof data?.strictCountryCode === 'boolean' && {
        strictCountryCode: data?.strictCountryCode,
      }),
    };
    mutateAddGroup(payload);
  };
  const submit = () => {
    void handleSubmit(onSubmit)();
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && ALLOWED_FILE_TYPES.includes(file.type)) {
      setValue('file', file, { shouldValidate: true });
    } else {
      handleAlert({ text: 'Please upload a valid file (CSV, XLS, or XLSX)', type: 'error' });
    }
  };

  const handleDownload = () => {
    const blob = new Blob([sampleCSVFIle], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'sampleDNC.csv';
    link.click();
  };
  const watchCountry = watch('countryCode');
  const countryPrefix = watchCountry?.prefix?.split('-')?.[0] || '';
  const normalizedPrefix = countryPrefix.startsWith('+') ? countryPrefix : `+${countryPrefix}`;
  const file = watch('file');

  return (
    <Modal
      open={drawerState}
      onClose={close}
      icon={Upload}
      title="Upload numbers to block"
      sub="A CSV or Excel file with the columns name, email, phone"
      width={520}
      foot={
        <>
          <Btn icon={Download} onClick={handleDownload} className="cx-dnc-sample">
            Sample file
          </Btn>
          <span className="grow" />
          <Btn onClick={close}>Cancel</Btn>
          <Btn tone="primary" disabled={!file || isPending} onClick={submit}>
            {isPending ? 'Uploading…' : 'Upload'}
          </Btn>
        </>
      }
    >
      <form
        className="cx-dnc-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="cx-dnc-field">
          <CustomSelect
            label={'Country'}
            isClearable
            options={countriesData?.map((country: any) => ({
              label: country?.name || '',
              value: country?.isoCode || '',
              prefix: country?.phonecode || '',
            }))}
            handleChange={(value) => {
              setValue('countryCode', value, { shouldValidate: true });
            }}
            value={watch('countryCode')}
            placeholder={'Select Country'}
            error={errors?.countryCode?.message as any}
          />
        </div>
        {watchCountry?.value && (
          <>
            <p className="cx-dnc-note">
              Write each number with its country prefix (for example {normalizedPrefix} XXXXXXXXXX).
            </p>
            <Controller
              name="strictCountryCode"
              control={control}
              defaultValue={true}
              render={({ field }) => (
                <RadioGroup
                  value={field.value ? 'only' : 'all'}
                  onValueChange={(value) => field.onChange(value === 'only')}
                  className="cx-dnc-radios"
                >
                  <div className="flex items-center gap-3">
                    <RadioGroupItem value="only" id="only-country" />
                    <Label htmlFor="only-country">Only accept numbers with this country code</Label>
                  </div>
                  <div className="flex items-center gap-3">
                    <RadioGroupItem value="all" id="all-countries" />
                    <Label htmlFor="all-countries">Convert every number to this country</Label>
                  </div>
                </RadioGroup>
              )}
            />
          </>
        )}
        <label htmlFor="dnc-file-upload" className="cx-dnc-drop">
          <UploadIcon aria-hidden="true" />
          <b>{file?.name || 'Choose a file'}</b>
          <span>.csv, .xlsx or .xls</span>
          <input
            id="dnc-file-upload"
            type="file"
            hidden
            accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
            onChange={onFileChange}
          />
        </label>
        <p className="cx-dnc-note">
          The server checks the columns straight away, then adds the rows in the background and
          tells you when it has finished. Numbers already blocked are skipped.
        </p>
      </form>
    </Modal>
  );
};

export default UploadDnc;
