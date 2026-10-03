import { Dialog, DialogContent } from '@/components/ui/dialog';
import { FC, useEffect } from 'react';
import { Button } from '@/components/ui/button';

import { CloseIcon } from '@/assets/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import * as yup from 'yup';
import { requiredString } from '@/lib/schema';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import { getDispositions, upsertDispositions } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
/* Also opened from the call-queue form, so the dialog brings its own styles. */
import '../../campaign-admin-polish.css';
import { RequiredFieldsProvider, requiredFieldsOf } from '@/components/ui/required-fields';

const DispositionSchema = yup.object().shape({
  name: requiredString('Name', 2, 50),
  description: requiredString('Description', 2, 500),
});

interface DispositionProps {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  editdata?: any;
}
const DispositionModal: FC<DispositionProps> = ({ modalState, setModalState, editdata }) => {
  const queryClient: any = useQueryClient();
  const {
    handleSubmit,
    register,
    setValue,
    formState: { errors },
  } = useForm<any>({
    defaultValues: {
      name: '',
      description: '',
      /* What picking this outcome DOES. Until 21 Sep 2026 a disposition was a
         name and nothing more: "do not call again" was stored and ignored. */
      endsLead: false,
      addsToDnc: false,
      schedulesCallback: false,
      retryPeriod: '',
      retryUnit: 'hr',
    },
    resolver: yupResolver(DispositionSchema),
    mode: 'onChange',
  });

  /* Existing outcomes, for the "Belongs to" choice. Only top-level ones
     (no parent of their own) may be parents, and never the one being edited. */
  const { data: existingDispositions = [] } = useQuery({
    queryKey: ['getDispositionsList', 'for-parent-choice'],
    queryFn: () =>
      getDispositions({
        page: 1,
        limit: 200,
        filters: [],
        search: '',
        sort: { key: 'createdAt', desc: true },
      }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });
  /* Raw textarea, not the shared Input, so it can't read this off a
     RequiredFieldsProvider the way Input does - a component can only consume
     a context value from a provider that is its own ancestor, and this
     component is the one that renders that provider. Asking the schema
     directly, the same way the provider itself does, sidesteps that. */
  const descriptionRequired = requiredFieldsOf(DispositionSchema).has('description');
  const parentOptions = (existingDispositions as any[]).filter(
    (row) => !row?.disposition?.parent && String(row?._id) !== String(editdata?._id || ''),
  );

  const { mutate: mutateUpsertDisposition, isPending: isPendingAddDisposition } = useMutation({
    mutationFn: upsertDispositions,
    onSuccess: () => {
      handleAlert({ text: 'Disposition upsert successfully!', type: 'success' });
      queryClient.invalidateQueries(['getDispositionsList'], { exact: true });
      setModalState(false);
    },
  });

  const onSubmit = (data: any) => {
    const payload = {
      dispositionType: 'AGENT',
      disposition: {
        name: data?.name,
        description: data?.description,
        /* Two-level outcomes: a sub-disposition names the one it belongs to.
           Empty means it is a top-level outcome in its own right. */
        parent: data?.parent || null,
      },
      outcome: {
        endsLead: Boolean(data?.endsLead),
        addsToDnc: Boolean(data?.addsToDnc),
        schedulesCallback: Boolean(data?.schedulesCallback),
        /* Blank = follow the campaign's own retry rules. */
        retryAfter:
          Number(data?.retryPeriod) > 0
            ? { period: Math.floor(Number(data.retryPeriod)), unit: data?.retryUnit || 'hr' }
            : null,
      },
      ...(editdata && { uuid: editdata?._id }),
    };

    mutateUpsertDisposition(payload);
  };

  useEffect(() => {
    setValue('description', editdata?.disposition?.description);
      setValue('parent', editdata?.disposition?.parent || '');
      /* Older outcomes carry no `outcome` block at all: both read as off. */
      setValue('endsLead', Boolean(editdata?.outcome?.endsLead));
      setValue('addsToDnc', Boolean(editdata?.outcome?.addsToDnc));
      setValue('schedulesCallback', Boolean(editdata?.outcome?.schedulesCallback));
      setValue('retryPeriod', editdata?.outcome?.retryAfter?.period ? String(editdata.outcome.retryAfter.period) : '');
      setValue('retryUnit', editdata?.outcome?.retryAfter?.unit || 'hr');
    setValue('name', editdata?.disposition?.name);

    return () => {};
  }, []);

  return (
    <Dialog open={modalState} onOpenChange={(val) => setModalState(val)}>
      <DialogContent
        className="mcm-campaign-admin-dialog sm:w-1/2  md:w-1/4 w-full p-3 max-h-[99%] overflow-y-auto"
        showCloseButton={false}
      >
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="w-full flex flex-col gap-3 justify-between h-full"
        >
          <RequiredFieldsProvider schema={DispositionSchema}>
          <div className="flex flex-col gap-1.5  text-900/80">
            <div className="mcm-cadm-dialog-title font-semibold truncate text-md flex items-center justify-between">
              {editdata ? 'Update Disposition' : 'Add Disposition'}
              <div
                onClick={() => setModalState(false)}
                className="cursor-pointer text-gray-500 ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
              >
                <CloseIcon className="w-3 h-3" />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-1.5 w-full">
              <Input
                type="text"
                placeholder="Enter name"
                label="Name"
                {...register('name')}
                error={(errors?.name as any)?.message}
                maxLength={50}
              />
            </div>
            {/* Two-level outcomes: "Not interested > Price" reads better in a
                report than forty flat labels. Only top-level outcomes are
                offered as a parent, and an outcome can never sit under itself. */}
            <div className="flex flex-col gap-1.5 w-full">
              <Label>Belongs to (optional)</Label>
              <select
                  className="border border-gray-300 rounded-xl text-sm p-3 focus:[outline:none!important] hover:border-primary focus:border-primary bg-white"
                {...register('parent')}
              >
                <option value="">— top-level outcome —</option>
                {parentOptions.map((row: any) => (
                  <option key={row._id} value={row._id}>
                    {row?.disposition?.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-4 w-full">
              <div className="flex flex-col gap-1.5 w-full">
                <div className="flex items-center justify-between">
                    <Label required={descriptionRequired}>Description</Label>
                  <div className="flex items-start ">
                    {(errors?.description as any)?.message && (
                      <ErrorTooltip text={(errors?.description as any)?.message} />
                    )}
                  </div>
                </div>
                <textarea
                  rows={3}
                  className={`border rounded-xl text-sm resize-none p-3 
  ${
    errors?.description?.message
      ? 'border-red-300 hover:border-red-300 focus:border-red-300 focus-visible:border-red-300'
      : 'border-gray-300 hover:border-primary focus:border-primary focus-visible:border-primary'
  } 
  focus:[outline:none!important]`}
                  placeholder="Enter description"
                  {...register('description')}
                  maxLength={501}
                />
              </div>
            </div>
            {/* The consequences. Each is off unless the admin turns it on, so
                nothing changes for an outcome created before this existed. */}
            <div className="flex flex-col gap-2 pt-1">
              <Label className="text-sm font-medium text-gray-900">When an agent picks this outcome</Label>
              <label className="flex items-start gap-2 text-sm text-gray-800">
                <input type="checkbox" className="mt-0.5" {...register('endsLead')} />
                <span>
                  <span className="font-medium">Finish with this person.</span>{' '}
                  <span className="text-gray-500">No more attempts, in this campaign or any other.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-800">
                <input type="checkbox" className="mt-0.5" {...register('addsToDnc')} />
                <span>
                  <span className="font-medium">Add the number to the do-not-call list.</span>{' '}
                  <span className="text-gray-500">Picking this outcome makes "do not call again" true.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-800">
                <input type="checkbox" className="mt-0.5" {...register('schedulesCallback')} />
                <span>
                  <span className="font-medium">A callback is owed.</span>{' '}
                  <span className="text-gray-500">The agent is asked when to ring back.</span>
                </span>
              </label>
              <div className="flex items-center gap-2 text-sm text-gray-800 flex-wrap">
                <span className="font-medium">Try again after</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  placeholder="—"
                  className="h-8 w-20 rounded-md border border-gray-300 px-2 text-sm"
                  {...register('retryPeriod')}
                />
                <select className="h-8 rounded-md border border-gray-300 px-2 text-sm" {...register('retryUnit')}>
                  <option value="min">minutes</option>
                  <option value="hr">hours</option>
                  <option value="day">days</option>
                </select>
                <span className="text-gray-500">
                  Leave it empty to follow the campaign's own retry rules. Ignored when the outcome finishes with the person.
                </span>
              </div>
            </div>
          </div>
          <div className="justify-end flex gap-2">
            <Button variant={'transparent'} type="button" onClick={() => setModalState(false)}>
              Cancel
            </Button>
            <Button variant={'primary'} type="submit" disabled={isPendingAddDisposition}>
              {isPendingAddDisposition ? 'Submitting...' : 'Submit'}
            </Button>
          </div>
          </RequiredFieldsProvider>
        </form>
        {/* <DialogFooter>
            <div className="justify-end flex gap-2">
              <Button variant={'transparent'} type="button" onClick={() => setModalState(false)}>
                Cancel
              </Button>
              <Button variant={'primary'} type="submit" disabled={isPendingAddDisposition}>
                {isPendingAddDisposition ? 'Submitting...' : 'Submit'}
              </Button>
            </div>
          </DialogFooter> */}
      </DialogContent>
    </Dialog>
  );
};

export default DispositionModal;
