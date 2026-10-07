import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useDispatch } from "react-redux";
import CommonButton from "../../CommonButton";
import { createDIDCountry, GetAllCountryJson } from "../action";
import { CountryvalidationSchema, } from "../schema";
import MultiSelect from "@/Widgets/MultiSelect";
import { QueryKeys } from "@/constants/queryKeys";
import { COUNTRY } from "../AddDIDPackageDrawer/type";
import { XIcon } from "@/assets/Icons";
import lookup from 'country-code-lookup';


const AddDIDCountryDrawer = () => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();



  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  }: any = useForm({
    defaultValues: {
      did_country: []
    },
    resolver: yupResolver<any>(CountryvalidationSchema),
    mode: "all",
  });
  const {
    did_country: watchCountry,
  } = watch();




  const { mutate: mutateCreateDIDCountry, isPending } = useMutation({
    mutationFn: createDIDCountry,
    onSuccess: (data: any) => {
      showSuccessToast(data?.message || "DID Countries added successfully");
      queryClient.invalidateQueries({ queryKey: [QueryKeys.DID_COUNTRY_LIST] });
      dispatch(setCloseDrawer());
    },
  });

  const { data: countriesJson } = useQuery({
    queryKey: ['countries'],
    queryFn: () => GetAllCountryJson(),
  });




  const handleSubmitForm = (data: any) => {
    const countryList = data?.did_country?.map((country: any) => {

      return {
        iso_code: country?.iso_code,
        name: country?.name,
        region: country?.region,
      };
    });

    const payload: any = {
      countries: countryList,
    };

    mutateCreateDIDCountry(payload);
  };




  const handleRemove = (index: number) => {
    const updated = watchCountry.filter((_:any, i: any) => i !== index);

    setValue("did_country", updated, {
      shouldValidate: true,
      shouldDirty: true,
    });
  };
  return (
    <>
      <form
        onSubmit={handleSubmit(handleSubmitForm)}
        className="flex flex-col px-4"
      >
        <div className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto w-full">
          <div className="flex flex-col gap-4">
            <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">

              <MultiSelect
                isSearch
                isSearchOnLabel
                placeholder="Select DID Countries"
                isValueShown={true}
                value={watchCountry}
                options={countriesJson?.result?.rows?.map((country: COUNTRY) => ({
                  label: country.name,
                  value: country.iso,
                  name: country.name,
                  iso_code: country.iso,

                }))}
                selectedOptions={watchCountry}
                onChange={(value) => {
                  const newValues = value?.length
                    ? value.map((item) => ({
                      ...item,
                      region: lookup.byIso(item.value || "")?.region || "",
                    }))
                    : [];

                 

                  setValue("did_country", newValues, {
                    shouldValidate: false,
                  });
                }}

                error={errors?.did_country?.message}
              />
            </div>
          </div>
          <div>
            {watchCountry?.length ? (
              watchCountry?.map((item: any, index: number) => {
                return (
                  <div key={index} className="inline-flex items-center rounded-lg bg-grey-300 px-2 py-1 text-sm font-medium text-grey-900 ring-1 ring-inset ring-grey-300 gap-1 capitalize mr-1 mb-1">
                    <span className="flex items-center gap-1"><p>{item?.name}</p>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemove(index);
                        }}
                        className="text-grey-500 hover:text-grey-500/80"
                      >
                        <XIcon className="w-4 h-4 text-red cursor-pointer" />
                      </button></span>
                  </div>


                )
              })
            ) : null}
          </div>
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
              isPending
                ? "Please wait..."
                : watchCountry?.length > 1 ? "Add Countries" : "Add Country"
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

    </>
  );
};

export default AddDIDCountryDrawer;
