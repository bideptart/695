//@ts-nocheck
import PhoneNumberInput from "../../../../Widgets/PhoneInput";
import CommonButton from "../../../CommonButton";
import CustomSelect from "../../../CustomSelect";
import TextInput from "../../../TextInput";
import countries from "../../../../data/country.json";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { ADD_MEMBER_INITIAL_VALUES, AddMemberSchema } from "./constant";
import { yupResolver } from "@hookform/resolvers/yup";
import { addMember, getAllDID, rolesList, siteList } from "./action";
import { showSuccessToast } from "@/Widgets/Toaster";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { getCompaniesSites } from "../../action";
import { Icon } from "@/assets";
import { RefreshCw } from "lucide-react";

/* One group of the form, under a small heading. Outside the drawer so that a
   re-render never re-mounts the fields (and never takes the focus away). */
const Band = ({ title, children }) => (
  <fieldset className="flex min-w-0 flex-col gap-4">
    <legend className="mb-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{title}</legend>
    {children}
  </fieldset>
);

const AddMemberDrawer = ({ initialData = {} }) => {
  const { id } = useParams();
  const { data: didList, isPending: isCarrierListPending } = useQuery({
    queryKey: ["getAllDID", id],
    queryFn: () => getAllDID({ company_uuid: id }),
    select: (data) => data,
    // enabled: !!watch("rate_card"),
  });
  const [showPassword, setShowPassword] = useState<any>({
    passowrd: false,
    confirmPassword: false,
  });
  // const [country, setCountry] = useState({});
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const {
    handleSubmit,
    watch,
    setValue,
    register,
    formState: { errors },
  } = useForm({
    defaultValues: ADD_MEMBER_INITIAL_VALUES,
    resolver: yupResolver(AddMemberSchema),
    mode: "all",
  });

  const { mutate: mutateAddMember, isPending: isSaving } = useMutation({
    mutationFn: addMember,
    onSuccess: (data) => {
      showSuccessToast(data?.message || "Success");
      dispatch(setCloseDrawer());
      queryClient.invalidateQueries({ queryKey: ["companyMemberList"] });
    },
  });

  const { data: siteListData } = useQuery({
    queryKey: ["siteListData", id],
    queryFn: () => getCompaniesSites({ company_uuid: id }),
    select: (data) => data || [],
  });

  const { data: roleListData } = useQuery({
    queryKey: ["roleListData", id],
    queryFn: () => rolesList({ company_uuid: id }),
    select: (data) => data?.data || [],
  });

  function generate4DigitRandom() {
    let randomNum = Math.floor(1000 + Math.random() * 9000);
    setValue("extension", randomNum, {
      shouldValidate: true,
    });
  }
  const togglePasswordVisibility = (field: any) => {
    setShowPassword((prev: any) => ({
      ...prev,
      [field]: !prev[field],
    }));
  };
  const onSubmit = async (data) => {
    const { site, role, country, confirmPassword, did, ...rest } = data;
    const body = {
      email: data?.email,
      extension: data?.extension,
      first_name: data?.first_name,
      last_name: data?.last_name,
      password: data?.password,
      phone: data?.phone,
      site_uuid: site?.value,
      role: role?.label,
      role_uuid: role?.value,
      // country: country?.label,
      // did: did?.label,
      // ...rest,
    };
    mutateAddMember({ data: body, company_id: id });
  };

  useEffect(() => {
    generate4DigitRandom();
  }, []);

  /* How many fields still need something, said beside Save. */
  const needing = Object.keys(errors || {}).length;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex h-full min-h-0 flex-col" data-testid="add-member">
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-5 pt-1 sm:px-5">
        <p className="text-[12.5px] leading-[18px] text-grey-700">
          The new user can sign in with this e-mail and password as soon as they are saved.
        </p>
        <Band title="Who they are">
          <TextInput
            placeholder="Enter Email"
            label="Email"
            mainClasses="w-full"
            {...register("email")}
            error={errors?.email?.message}
          />
          <div className="flex gap-4 max-sm:flex-col">
            <TextInput
              placeholder="Enter First Name"
              label="First Name"
              mainClasses="w-full"
              {...register("first_name")}
              error={errors?.first_name?.message}
            />
            <TextInput
              placeholder="Enter Last Name"
              label="Last Name"
              mainClasses="w-full"
              {...register("last_name")}
              error={errors?.last_name?.message}
            />
          </div>
        </Band>
        <Band title="What they can do">
          <div className="flex gap-4 max-sm:flex-col">
            <CustomSelect
              options={roleListData?.result?.rows
                ?.filter((item) => item?.name !== "ADMIN")
                ?.map((item) => ({
                  label: item?.name,
                  value: item?.uuid,
                }))}
              onChange={(value) => {
                setValue("role", value, {
                  shouldValidate: true,
                });
              }}
              value={watch("role")}
              isSearch={true}
              label="Role"
              placeholder="Select Role"
              threshold={300}
              error={errors?.role?.value?.message}
            />
            <CustomSelect
              mainClasses="w-full"
              options={
                siteListData?.data?.result?.rows?.length
                  ? siteListData?.data?.result?.rows?.map((item) => ({
                      label: item?.name,
                      value: item?.uuid,
                    }))
                  : []
              }
              onChange={(value) => {
                setValue("site", value, {
                  shouldValidate: true,
                });
              }}
              value={watch("site")}
              isSearch={true}
              label="Site"
              placeholder="Select Site"
              threshold={300}
              error={errors?.site?.value?.message}
            />
          </div>
        </Band>
        <Band title="How they are reached">
          <div className="flex gap-4 max-sm:flex-col">
            <div className="flex w-full min-w-0 items-end gap-2">
              <TextInput
                placeholder="Enter Extension"
                label="Extension"
                mainClasses="w-full"
                {...register("extension")}
                type="number"
                maxLengthToValidate={4}
                error={errors?.extension?.message}
              />
              <button
                type="button"
                onClick={generate4DigitRandom}
                aria-label="Pick another extension"
                title="Pick another extension"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#d5e3ec] text-primary-500 hover:border-primary focus-visible:ring-2 focus-visible:ring-primary/40 outline-none"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <PhoneNumberInput
              label="Phone"
              extraClasses="w-full"
              onChange={(value) => {
                setValue("phone", value, { shouldValidate: true });
              }}
              value={watch("phone")}
              error={errors?.phone?.message}
            />
          </div>
        </Band>
        <Band title="Signing in">
          <div className="flex gap-4 max-sm:flex-col">
            <TextInput
              placeholder="Enter Password"
              IconPosition="right-1 inset-y-0 pl-2"
              onClick={() => togglePasswordVisibility("password")}
              Icon={
                showPassword?.password ? (
                  <Icon name="EyeLineOff" />
                ) : (
                  <Icon name="EyeLine" />
                )
              }
              label="Password"
              mainClasses="w-full"
              {...register("password")}
              type={showPassword?.password ? "text" : "password"}
              error={errors?.password?.message}
            />
            <TextInput
              placeholder="Enter confirm Password"
              IconPosition="right-1 inset-y-0 pl-2"
              onClick={() => togglePasswordVisibility("confirmPassword")}
              Icon={
                showPassword?.confirmPassword ? (
                  <Icon name="EyeLineOff" />
                ) : (
                  <Icon name="EyeLine" />
                )
              }
              label="Confirm Password"
              mainClasses="w-full"
              {...register("confirmPassword")}
              type={showPassword?.confirmPassword ? "text" : "password"}
              error={errors?.confirmPassword?.message}
            />
          </div>
        </Band>
      </div>
      {/* Docked under the scroll area, always in sight; says what is still needed. */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-grey-300 bg-white px-4 pb-3 pt-2.5 shadow-[0_-10px_18px_-16px_rgba(16,24,40,0.45)] sm:px-5" data-testid="action-bar">
        {needing ? (
          <p className="mr-auto min-w-0 text-[12px] leading-4 text-grey-700" data-testid="action-why">
            {needing === 1 ? "One field needs attention." : `${needing} fields need attention.`}
          </p>
        ) : null}
        <CommonButton
          submitText={"Cancel"}
          btnType="button"
          bgColor="bg-white"
          textColor="text-primary"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:text-primary/80"
          onClick={() => dispatch(setCloseDrawer())}
        />
        <CommonButton
          submitText={isSaving ? "Saving…" : "Save"}
          btnType="submit"
          disabled={isSaving}
          isPending={isSaving}
          border="border-grey-500/30"
          textColor="text-white"
          bgColor="bg-primary"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:bg-primary/80"
        />
      </div>
    </form>
  );
};
export default AddMemberDrawer;
