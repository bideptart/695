import React from 'react'
import CustomSelect from '../CustomSelect';
import TextInput from '../TextInput';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GetAllCountryJson } from '../DIDNumber/action';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { updateratesSchema } from './schema';
import CommonButton from '../CommonButton';
import { showSuccessToast } from '@/Widgets/Toaster';
import { updateRatesMultiple } from './action';
import { useParams } from 'react-router';
const callTypeOptions = [
    {
        id: "1",
        label: "Mobile",
        value: "Mobile",
    },
    {
        id: "2",
        label: "Landline",
        value: "Landline",
    },
];

const chnageTypeOptions = [
    {
        label: "increase",
        value: "increase",
    },
    {
        label: "decrease",
        value: "decrease",
    },
];

const initialValues = {
    destination: { label: '', value: '' },
    type: { label: '', value: '' },
    rate: "",
    callType: { label: '', value: '' },
};
export const UpdateRates = ({ service }: { service: string }) => {
    const queryClient = useQueryClient();
    const { uuid } = useParams();
    const { data: countriesJson } = useQuery({
        queryKey: ['countries'],
        queryFn: () => GetAllCountryJson(),
    });


    const {
        handleSubmit,
        watch,
        setValue,
        register,
        formState: { errors },
    } = useForm({
        defaultValues: initialValues,
        resolver: yupResolver(updateratesSchema),
        mode: "all",
    });

    const { mutate: mutateRate, isPending } = useMutation({
        mutationFn: updateRatesMultiple,
        onSuccess: (data) => {


            queryClient.invalidateQueries({ queryKey: ["destinationLists"] });
            showSuccessToast(data?.data?.message || "Rates updated successfully");
            setValue("destination", { label: '', value: '' });
            setValue("callType", { label: '', value: '' });
            setValue("type", { label: '', value: '' });
            setValue("rate", "");
        },

    });

    const onSubmit = async (data) => {
        const {
            destination,
            rate,
            callType,
            type,
        } = data;
        try {
            const payload = {
                ratecard_uuid: uuid,
                percentage: rate,
                alpha2code: destination?.value,
                service: service,
                is_increase: type?.value == 'increase' ? true : false,
                type: callType?.value,
            };

            await mutateRate(payload);

        } catch (error) {
            console.error(error);
        }
    };
    return (
        <form
            className="flex gap-1 w-full justify-end"
            onSubmit={handleSubmit(onSubmit)}
        >
            <CustomSelect
                options={callTypeOptions}
                onChange={(value) => {

                    setValue("callType", value, { shouldValidate: true });
                }}
                value={watch("callType")}
                isSearch={false}
                label="Call Type"
                placeholder="Select Call Type"
                threshold={300}
                error={errors?.callType?.label?.message}
            />
            <CustomSelect
                options={(countriesJson?.result?.rows || []).map((country) => ({
                    label: country?.name,
                    value: country?.iso,
                }))}
                onChange={(value) => {
                    setValue("destination", value, { shouldValidate: true });
                }}
                value={watch("destination")}
                isSearch={true}
                label="Destination"
                placeholder="Select Destination"
                threshold={300}
                error={errors?.destination?.label?.message}
            />
            <CustomSelect
                options={chnageTypeOptions}
                onChange={(value) => {
                    setValue("type", value, { shouldValidate: true });
                }}
                value={watch("type")}
                isSearch={false}
                label="Select change Type"
                placeholder="Select type"
                threshold={300}
                error={errors?.type?.label?.message}
            />
            <TextInput
                placeholder="Enter Rate"
                label="Rate (%)"
                mainClasses="w-full"
                {...register("rate")}
                type="number"
                maxLengthToValidate={5}
                error={errors?.rate?.message}
            />
            <CommonButton
                submitText={"Save"}
                btnType="submit"
                border="border-grey-500/30"
                textColor="text-white"
                bgColor="bg-[#009FC9]"
                extraClasses="cursor-pointer"
                hoverBgColor="hover:bg-[#009FC9]/80"
                onClick={() => handleSubmit(onSubmit)()}
                disabled={isPending}
            />
        </form>
    )
}
