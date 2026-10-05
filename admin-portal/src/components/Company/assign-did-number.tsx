import type { ComponentType } from "react";
import { Controller, useForm, type Resolver } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import Dialog from "@/Widgets/Dialog";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import { showSuccessToast } from "@/Widgets/Toaster";
import countryList from "@/data/country.json";
import CustomSelect from "../CustomSelect";
import PhoneInput, { type CountryData } from "react-phone-input-2";
import { useMutation } from "@tanstack/react-query";
import { assignDIDNumber } from "./action";
import { CYCLES } from "@/lib/planState";
import { BUTTON_PAD, FIELD_PAD } from "./ManageCompanyDrawer";

/* The period is named as the tenant portal names a billing cycle
   (lib/planState.CYCLES); only the number of months is sent. */
const DID_PERIOD_MAP = Object.fromEntries(CYCLES.map((cycle) => [cycle.months, cycle.label]));

const didSchema = yup.object().shape({
  did_name: yup.string().required("DID Name is required"),
  did_number: yup
    .string()
    .nullable()
    .matches(/^\+?[1-9]\d{1,14}$/, "Enter a valid phone number")
    .required("Enter a valid phone number")
    .typeError("Enter a valid phone number"),
  country: yup.object().required("Country is required"),
  state: yup.string().required("State is required"),
  city: yup.string().required("City is required"),
  did_cost: yup
    .number()
    .typeError("DID Cost must be a number")
    .positive("Cost must be positive")
    .required("DID Cost is required"),
  did_period: yup
    .object({
      label: yup.string().required("DID Period is required"),
      value: yup.string().required("DID Period is required"),
    })
    .typeError("DID Period is required")
    .required("DID Period is required"),
});

type SelectOption = { label?: string; value?: string; countryCode?: string };

/* The form as it is held while it is filled in (the schema above says what a
   finished one must be): a country and a period are chosen as options. */
type DidValues = {
  did_name: string;
  did_number: string;
  country: SelectOption | null;
  state: string;
  city: string;
  did_cost: string;
  did_period: SelectOption | string;
};

const defaultValues: DidValues = {
  did_name: "",
  did_number: "",
  country: null,
  state: "",
  city: "",
  did_cost: "",
  did_period: "",
};

/* The shared select is untyped (its props are read from its defaults); this
   is the part of it used here, typed. */
const Select = CustomSelect as unknown as ComponentType<{
  options: SelectOption[];
  onChange: (value: SelectOption) => void;
  value?: SelectOption | string | null;
  isSearch?: boolean;
  error?: string;
  label?: string;
  placeholder?: string;
  threshold?: number;
  padding?: string;
  name?: string;
}>;

type AssignProps = {
  dahsboardDialogData: { dialogModal?: boolean; dialogDataDetails?: { uuid?: string } };
  setDialogData?: (next: { dialogModal: boolean; dialogDataDetails: Record<string, unknown> }) => void;
};

/* Laid out for a short screen and a phone: as wide as a phone allows (it was
   30% of the window - about 117px on a phone), every field at its own height,
   and Cancel and Submit docked at the bottom of the dialog's one scroll area,
   so they stay in sight when the fields do not all fit. */
const SELECT_PAD = "px-3 py-2";

const AssignDIDNumber = ({
  dahsboardDialogData,
  setDialogData = () => {},
}: AssignProps) => {
  const { dialogModal = false, dialogDataDetails = {} } = dahsboardDialogData;
  //console.log({ dialogDataDetails });
  const { mutate: mutateAssignDIDNumber, isPending } = useMutation({
    mutationFn: assignDIDNumber,
    onSuccess: (data) => {
      showSuccessToast((data as { message?: string } | undefined)?.message || "DID Assigned Successfully");
      reset();
      setDialogData({ dialogModal: false, dialogDataDetails: {} });
    },
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    watch,
    setValue,
    control,
  } = useForm<DidValues>({
    /* The schema's own types are those of a finished form; the resolver is the same at run time. */
    resolver: yupResolver(didSchema) as unknown as Resolver<DidValues>,
    defaultValues,
  });

  const onSubmit = async (values: DidValues) => {
    //console.log({ values, dahsboardDialogData });
    const { country, did_period, did_name, ...otherValues } = values;
    // return
    const data = {
      ...otherValues,
      country: country?.value,
      name: did_name,
      duration: Number(typeof did_period === "object" ? did_period?.value : undefined),
      company_uuid: dialogDataDetails?.uuid,
    };
    mutateAssignDIDNumber(data);
  };

  return (
    <Dialog
      show={dialogModal}
      hideCancel
      showCloseIcon
      title="Assign number"
      mainClass="w-full max-w-lg"
      hideSubmit
      onClose={() => {
        reset();
        setDialogData({ dialogModal: false, dialogDataDetails: {} });
      }}
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-3 min-h-[25vh] pt-3"
      >
        <TextInput
          label="DID Name"
          placeholder="Enter DID Name"
          {...register("did_name")}
          error={errors.did_name?.message}
          padding={FIELD_PAD}
        />

        <Controller
          name="did_number"
          control={control}
          rules={{ required: "DID Number is required" }}
          render={({ field }) => (
            <>
              <p className="text-grey-900 font-medium">Enter DID Number</p>
              {/* <PhoneInput
                                country={"us"}
                                value={field.value}
                                onChange={(value, countryData: any, e, formattedValue) => {
                                    // detect when the user changes the country
                                    const currentDialCode = `+${countryData?.dialCode}`;
                                    const prevDialCode = field?.value?.match(/^\+\d+/)?.[0];

                                    // if dial code changed -> reset number to just new dial code
                                    if (prevDialCode && prevDialCode !== currentDialCode) {
                                        value = currentDialCode;
                                    }

                                    field.onChange(value);

                                    if (countryData?.countryCode) {
                                        const matched = countryList?.find(
                                            (item: any) =>
                                                item?.alpha2code?.toLowerCase() ===
                                                countryData?.countryCode?.toLowerCase()
                                        );

                                        setValue(
                                            "country",
                                            {
                                                label: matched?.countryname || countryData?.name,
                                                value: matched?.alpha2code || `+${countryData?.dialCode}`,
                                            } as any,
                                            { shouldValidate: true }
                                        );
                                    }
                                }}
                                inputStyle={{
                                    backgroundColor: "transparent",
                                    width: "100%",
                                }}
                                inputClass="w-full"
                                enableAreaCodes={true}
                                countryCodeEditable={false}
                            /> */}
              <PhoneInput
                country={"us"}
                value={field.value}
                onChange={(value: string, countryData: Partial<CountryData>, e: unknown) => {
                  const matched = countryList?.find(
                    (item) =>
                      item?.alpha2code?.toLowerCase() ===
                      countryData?.countryCode?.toLowerCase()
                  );
                  //console.log({ countryData, matched });
                  /* Which of the phone input's own events this is: a country picked, or a number typed. */
                  const how = (e as { _reactName?: string } | null)?._reactName;
                  if (how === "onClick") {
                    const dialCode = `+${countryData?.dialCode || ""}`;
                    // reset phone number to just dial code
                    setValue("did_number", dialCode, { shouldValidate: true });

                    setValue(
                      "country",
                      {
                        label: matched?.countryname || countryData?.name,
                        value:
                          matched?.alpha2code || `+${countryData?.dialCode}`,
                      },
                      { shouldValidate: true }
                    );
                  } else if (how === "onChange") {
                    field.onChange(value);
                    setValue(
                      "country",
                      {
                        label: matched?.countryname || countryData?.name,
                        value:
                          matched?.alpha2code || `+${countryData?.dialCode}`,
                      },
                      { shouldValidate: true }
                    );
                  }
                }}
                inputStyle={{
                  backgroundColor: "transparent",
                  width: "100%",
                }}
                inputClass="w-full"
                enableAreaCodes={false}
                countryCodeEditable={false}
              />

              {errors?.did_number?.message ? (
                <p className="text-red-500 text-xs">
                  {errors?.did_number?.message}
                </p>
              ) : null}
            </>
          )}
        />

        <div className="grid grid-cols-2 gap-3">
          <Select
            options={countryList?.map((item) => ({
              label: item?.countryname,
              value: item?.alpha2code,
              countryCode: item?.countryprefix,
            }))}
            onChange={(val) => {
              //console.log({ val });
              setValue("country", val, {
                shouldValidate: true,
              });
              setValue("did_number", val?.countryCode as string, {
                shouldValidate: true,
              });
            }}
            value={watch("country")}
            isSearch={true}
            error={errors?.country?.message}
            label="Country"
            threshold={0}
            padding={SELECT_PAD}
          />

          <TextInput
            label="State"
            placeholder="Enter State"
            {...register("state")}
            error={errors.state?.message}
            padding={FIELD_PAD}
          />
        </div>
        <TextInput
          label="City"
          placeholder="Enter City"
          {...register("city")}
          error={errors.city?.message}
          padding={FIELD_PAD}
        />
        <div className="grid grid-cols-2 gap-3">
          <Controller
            name="did_cost"
            control={control}
            render={({ field }) => (
              <TextInput
                className="h-8 min-h-8 text-sm"
                {...field}
                type="text"
                label="DID Cost"
                placeholder="Enter DID Cost"
                onChange={(e) => {
                  let value = e.target.value;

                  value = value.replace(/[^0-9.]/g, "");

                  const parts = value.split(".");
                  if (parts.length > 2) {
                    value = `${parts[0]}.${parts[1]}`;
                  }

                  if (
                    value.length > 1 &&
                    value.startsWith("0") &&
                    value[1] !== "."
                  ) {
                    value = value.replace(/^0+/, "");
                  }

                  if (value.includes(".")) {
                    const [integer, decimal] = value.split(".");
                    value = `${integer}.${decimal.substring(0, 2)}`;
                  }

                  const numericValue = parseFloat(value);

                  if (!isNaN(numericValue) && numericValue > 1000) {
                    value = value.slice(0, -1);
                  }

                  if (value === "." || value === "") {
                    value = "";
                  }

                  field.onChange(value);
                }}
                value={field.value || ""}
                error={errors.did_cost?.message}
                padding={FIELD_PAD}
              />
            )}
          />

          <Select
            label="DID Period"
            placeholder="Select Period"
            {...register("did_period")}
            options={Object.entries(DID_PERIOD_MAP).map(([key, value]) => ({
              label: value,
              value: key,
            }))}
            onChange={(value) => {
              setValue("did_period", value, { shouldValidate: true });
            }}
            value={watch("did_period")}
            error={errors.did_period?.message}
            padding={SELECT_PAD}
          />
        </div>

        <div className="sticky bottom-0 z-10 -mb-px flex justify-end gap-2 border-t border-grey-300 bg-white pb-1 pt-3">
          <CommonButton
            submitText="Cancel"
            btnType="button"
            bgColor="bg-grey"
            hoverBgColor="hover:bg-grey/90"
            textColor="text-primary"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            padding={BUTTON_PAD}
            onClick={() => {
              reset();
              setDialogData({ dialogModal: false, dialogDataDetails: {} });
            }}
          />
          <CommonButton
            submitText={isPending ? "Submitting..." : "Submit"}
            disabled={isPending}
            btnType="submit"
            bgColor="bg-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-white"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            padding={BUTTON_PAD}
          />
        </div>
      </form>
    </Dialog>
  );
};

export default AssignDIDNumber;
