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
      ...(editdata && { uuid: editdata?._id }),
    };

    mutateUpsertDisposition(payload);
  };

  useEffect(() => {
    setValue('description', editdata?.disposition?.description);
    setValue('parent', editdata?.disposition?.parent || '');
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
