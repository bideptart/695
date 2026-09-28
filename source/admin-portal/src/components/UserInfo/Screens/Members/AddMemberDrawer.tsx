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

const AddMemberDrawer = ({ initialData = {} }) => {
  const { id } = useParams();
  const { data: didList, isPending: isCarrierListPending } = useQuery({
    queryKey: ["getAllDID"],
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

  const { mutate: mutateAddMember } = useMutation({
    mutationFn: addMember,
    onSuccess: (data) => {
      showSuccessToast(data?.message || "Success");
      dispatch(setCloseDrawer());
      queryClient.invalidateQueries({ queryKey: ["companyMemberList"] });
    },
  });

  const { data: siteListData } = useQuery({
    queryKey: ["siteListData"],
    queryFn: () => getCompaniesSites({ company_uuid: id }),
    select: (data) => data || [],
  });

  const { data: roleListData } = useQuery({
    queryKey: ["roleListData"],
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

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col px-4">
      <div className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto">
        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
          <TextInput
            placeholder="Enter Email"
            label="Email"
            mainClasses="w-full"
            {...register("email")}
            error={errors?.email?.message}
          />
          <TextInput
            placeholder="Enter First Name"
            label="First Name"
            mainClasses="w-full"
            {...register("first_name")}
            error={errors?.first_name?.message}
          />
        </div>
        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
          <TextInput
            placeholder="Enter Last Name"
            label="Last Name"
            mainClasses="w-full"
            {...register("last_name")}
            error={errors?.last_name?.message}
          />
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
            // mainWidth="w-[33%]"
          />
        </div>
        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
          <div className="flex items-end gap-2 w-full ">
            <TextInput
              placeholder="Enter Extension"
              label="Extension"
              mainClasses="w-full"
              {...register("extension")}
              type="number"
              maxLengthToValidate={4}
              error={errors?.extension?.message}
            />
            <CommonButton
              btnType="button"
              bgColor="bg-white"
              border="border-[#009FC9]"
              hoverBgColor="hover:bg-[#009FC9]/90"
              textColor="text-[#009FC9]"
              extraClasses="hover:text-white"
              contentClasses="flex-row-reverse"
              isIcon={true}
              Icon={<Icon name="Refresh" className="w-5 h-5" />}
              onClick={generate4DigitRandom}
            />
          </div>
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
        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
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
        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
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
        {/*<div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
          <CustomSelect
            label="DID"
            mainClasses="w-full"
            options={
              didList?.data?.result?.rows?.map((item) => ({
                label: item?.did_number,
                value: item?.uuid,
              })) || []
            }
            onChange={(value) => {
              setValue("did", value, {
                shouldValidate: true,
              });
            }}
            value={watch("did")}
            isSearch={true}
            placeholder="Select DID"
            threshold={300}
            error={errors?.did?.value?.message}
          />
        </div>
        */}
      </div>
      <div className="flex justify-end gap-2 px-4">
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
          submitText={"Save"}
          btnType="submit"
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
