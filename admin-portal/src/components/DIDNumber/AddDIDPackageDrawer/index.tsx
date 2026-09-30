import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useDispatch } from "react-redux";
import TextInput from "../../TextInput";
import CustomSelect from "../../CustomSelect";
import CommonButton from "../../CommonButton";
import Tooltip from "../../Tooltip";
import { NoticeLine } from "@/assets/Icons";
import { createDIDPackage, getDIDCountryList, isPackageExists, updateDIDPackage, validatePackageAgainestCountry } from "../action";
import { validationSchema } from "../schema";
import { useEffect, useState } from "react";
import { initialPackageValues } from "./constant";
import { ConfirmationAlert } from "@/Widgets";
import { QueryKeys } from "@/constants/queryKeys";
import { DID_TYPE } from "./type";



const AddDIDPackageDrawer = ({ initialData = {} }: any) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [iso, setIso] = useState(initialData?.did_country?.[0]?.country_code_iso2 || '');
  const [didTypeOptionState, setDidTypeOptionState] = useState<DID_TYPE[]>([]);
  const [showPackageConfirmation, setShowPackageConfirmation] = useState({
    confirmationAlert: false,
    payload: {},
  });
  const {
    handleSubmit,
    watch,
    setValue,
    register,
    formState: { errors },
  }: any = useForm({
    defaultValues: initialPackageValues,
    resolver: yupResolver<any>(validationSchema),
    mode: "all",
  });
  //console.log(initialData, 'initialData');

  const { packages_type, did_country } = watch();
  const { mutate: mutateDIDPackage, isPending } = useMutation({
    mutationFn: createDIDPackage,
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: [QueryKeys.DID_PACKAGE_LIST] });
      showSuccessToast(data?.message || "DID Package created successfully");
      dispatch(setCloseDrawer());
    },
  });
  const { mutate: mutateUpdateDIDPackage, isPending: isPendingUpdate } =
    useMutation({
      mutationFn: updateDIDPackage,
      onSuccess: (data: any) => {
        queryClient.invalidateQueries({ queryKey: [QueryKeys.DID_PACKAGE_LIST], exact: false });
        showSuccessToast(data?.message || "DID Package updated successfully");
        dispatch(setCloseDrawer());
      },
    });

  const { data: countriesJson } = useQuery({
    queryKey: ['countries'],
    queryFn: () => getDIDCountryList({ page: 1, limit: 100, sort_col: 'country_name', sort_dir: "ASC" }),
  });

  const { data: didTypeOptions } = useQuery({
    queryKey: ['didTypeOptions', iso],
    queryFn: () => validatePackageAgainestCountry(iso),
    enabled: !!iso,
  });


  useEffect(() => {
    if (didTypeOptions?.result?.rows?.length) {
      const temp = didTypeOptions.result.rows.map((item: any) => {
        const name = item?.name?.toLowerCase(); // normalize

        return {
          label: item?.name,
          value:
            name === "local"
              ? "LOCAL_DID"
              : name === "toll-free" ||
                name === "toll free" ||
                name === "tollfree"
                ? "TOLLFREE_DID"
                : name === "mobile"
                  ? "MOBILE_DID"
                  : "",
        };
      });

      setDidTypeOptionState(temp);
    }
  }, [didTypeOptions]);





  const { data: isPackageExistsData } = useQuery({
    queryKey: ["isPackageExists", packages_type?.value, did_country?.value],
    queryFn: () =>
      isPackageExists({
        packages_type: packages_type?.value,
        did_country: did_country?.value,
      }),
    enabled:
      !!packages_type?.value && !!did_country?.value && !initialData?.uuid,
  });



  const { is_exists = false } = isPackageExistsData?.data?.result || {};


  const handleSubmitForm = (data: any) => {
    //console.log({ data });
    const {
      yearly_cost,
      six_month_cost,
      quarterly_cost,
      monthly_cost,
      // card_proccessing_fees,
      // gst,
      packages_type,
      did_country,
    } = data;
    const payload: any = {
      packages_type: packages_type?.value,
      did_country: did_country?.value,
      cost: {
        monthly_cost,
        quarterly_cost,
        six_month_cost,
        yearly_cost
      },
      // {
      //   card_proccessing_fees: Number(card_proccessing_fees),
      //   gst: Number(gst),
      // },


    };
    if (initialData?.uuid) {
      payload.uuid = initialData?.uuid;
      mutateUpdateDIDPackage(payload);
    } else {
      if (is_exists) {
        setShowPackageConfirmation({
          confirmationAlert: true,
          payload: payload,
        });
      } else {
        mutateDIDPackage(payload);
      }
    }
  };
  //console.log(didTypeOptionState, ' countriesJson?.data?.result?.rows');

  useEffect(() => {
    if (initialData?.uuid) {
      const selectedIso = initialData?.did_country?.[0]?.country_code_iso2;
      const matchedCountry =
        countriesJson?.data?.result?.rows?.find(
          (item: any) => item?.country_code_iso2 === selectedIso
        ) || null;

      const matchedDIDType = didTypeOptionState?.find(
        (item: any) => initialData?.packages_type === item?.value
      );

      setValue("packages_type", matchedDIDType);
      setValue(
        "did_country",
        {
          label: matchedCountry?.country_name,
          value: matchedCountry?.country_code_iso2,
        }
      );
      const costArray = Object.values(initialData?.cost || []);
      if (costArray?.length) {
        const typeMap: Record<string, string> = {
          MONTHLY: "monthly_cost",
          QUARTERLY: "quarterly_cost",
          SIX_MONTH: "six_month_cost",
          YEARLY: "yearly_cost",
        };

        costArray?.forEach((item: any) => {
          const key = typeMap[item?.type];
          if (key) {
            //console.log({ key });
            setValue(key, {
              original_price: item?.original_price || 0,
              discount_price: item?.discount_price || 0,
              discount: item?.discount || 0,
              type: item?.type,
              discount_enabled: item?.discount_enabled || false,
            });
          }
          // if ("gst" in item || "card_proccessing_fees" in item) {
          //   if (item?.gst) {
          //     setValue("gst", item.gst);
          //   }
          //   if (item?.card_proccessing_fees) {
          //     setValue("card_proccessing_fees", item.card_proccessing_fees);
          //   }
          // }
        });
      }
    }
  }, [initialData, countriesJson, didTypeOptionState]);

  return (
    <>
      <form
        onSubmit={handleSubmit(handleSubmitForm)}
        className="flex flex-col px-4"
      >
        <div className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto w-full">
          <div className="flex flex-col gap-4">
            <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
              <CustomSelect
                options={
                  countriesJson?.data?.result?.rows?.map((item: any) => ({
                    label: item?.country_name,
                    value: item?.country_code_iso2,
                    iso_code: item?.country_code_iso2,
                  })) as any
                }
                onChange={(value: any) => {
                  setIso(value?.iso_code);
                  setValue("did_country", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("did_country")}
                isSearch={true}
                error={errors?.did_country?.value?.message}
                label="DID Country"
                threshold={0}
              />
              <CustomSelect
                options={didTypeOptionState || []}
                disabled={!watch("did_country")?.value}
                onChange={(value: any) => {
                  setValue("packages_type", value, {
                    shouldValidate: true,
                  });
                }}
                error={errors?.packages_type?.value?.message}
                value={watch("packages_type") as any}
                isSearch={false}
                label="DID Type"
                threshold={200}
              />
            </div>
            <div className="flex flex-col w-full gap-3">
              <h6 className="text-secondary flex items-center gap-1.5 font-semibold">
                DID Package cost
              </h6>
              <div className="flex sm:gap-4 xs:gap-5 flex-col">
                <div className="flex flex-col w-1/2 gap-1.5">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-grey-900">Monthly Cost</p>
                    {errors?.monthly_cost?.message && (
                      <Tooltip text={errors?.monthly_cost?.message}>
                        <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                      </Tooltip>
                    )}
                  </div>
                  <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                    <div className="bg-primary text-white flex items-center justify-center px-5 rounded-tl-lg rounded-bl-lg font-bold whitespace-nowrap min-w-10">
                      <p>$</p>
                    </div>
                    <TextInput
                      {...register("monthly_cost.original_price")}
                      error={errors?.monthly_cost?.message}
                      placeholder={"Enter Monthly Cost"}
                      mainClasses="w-full gap-0"
                      inputClass="bg-grey-100 flex-row"
                      type="number"
                      onChange={(e) => {
                        setValue(
                          "monthly_cost.original_price",
                          Number(e.target.value),
                          {
                            shouldValidate: true,
                          }
                        );
                        setValue(
                          "quarterly_cost.original_price",
                          Number(e.target.value) * 3,
                          {
                            shouldValidate: true,
                          }
                        );
                        setValue(
                          "six_month_cost.original_price",
                          Number(e.target.value) * 6,
                          { shouldValidate: true }
                        );
                        setValue(
                          "yearly_cost.original_price",
                          Number(e.target.value) * 12,
                          {
                            shouldValidate: true,
                          }
                        );
                      }}
                      onInput={(e: React.ChangeEvent<HTMLInputElement>) => {
                        e.target.value = e.target.value.replace(/\D/g, "");
                      }}
                      // value={watch("monthly_cost.original_price")}
                      extraClasses="text-sm border-primary rounded-tr-lg rounded-br-lg rounded-s-none focus:ring-0"
                    />
                  </div>
                </div>
                {/* <p className="font-medium text-grey-900">Discounted Cost</p> */}
              </div>
            </div>
          </div>
          {/* <BillingPeriodComponent formInstance={formInstance} /> */}
          {/* <div className="flex  focus:primary-500/30 w-full gap-4">
            <div className="flex flex-col w-1/2">
              <TextInput
                {...register("gst")}
                mainClasses="w-full gap-0"
                inputClass="bg-grey-100 flex-row"
                type="number"
                label="GST Fee (%)"
                placeholder="Enter GST Fee "
                extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg  focus:ring-0"
                error={errors?.gst?.message}
              />
            </div>
            <div className="flex flex-col w-1/2">
              <TextInput
                {...register("card_proccessing_fees")}
                mainClasses="w-full gap-0"
                inputClass="bg-grey-100 flex-row"
                type="number"
                label="Call Processing Fee (%)"
                placeholder="Enter Call Processing Fee "
                extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg  focus:ring-0"
                error={errors?.card_proccessing_fees?.message}
              />
            </div>
          </div> */}
        </div>

        <div className="flex justify-end gap-2 px-4">
          <CommonButton
            submitText={"Cancel"}
            btnType="button"
            bgColor="bg-white"
            border="border-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-primary"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            onClick={() => dispatch(setCloseDrawer())}
          />

          <CommonButton
            submitText={
              initialData?.uuid
                ? "Update"
                : isPending || isPendingUpdate
                  ? "Please wait..."
                  : "Continue"
            }
            btnType="submit"
            bgColor="bg-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-white"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
          />
        </div>
      </form>
      <ConfirmationAlert
        show={!!showPackageConfirmation?.confirmationAlert}
        onClose={() =>
          setShowPackageConfirmation({ confirmationAlert: false, payload: {} })
        }
        isLoading={false}
        onConfirm={() => {
          mutateDIDPackage(showPackageConfirmation?.payload);
          setShowPackageConfirmation({ confirmationAlert: false, payload: {} });
          dispatch(setCloseDrawer());
        }}
        message={`This type of package already exists. Do you want to update it?`}
      />
    </>
  );
};

export default AddDIDPackageDrawer;
