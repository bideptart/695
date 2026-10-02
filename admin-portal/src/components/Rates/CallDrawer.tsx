//@ts-nocheck
import { useState, FC, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { CloseIcon, ExcelIcon, NoticeLine } from "../../assets/Icons";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import { insertRates, updateRates, upsertRates } from "./action";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import Tooltip from "../Tooltip";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { showSuccessToast } from "../../Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import { CallValidationSchema, editCallValidationSchema } from "./schema";
import { Icon } from "../../assets";
import { downloadCSV } from "./constant";
const CallRatesDrawer: FC = ({ onClose = () => null, initialData = null }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const { auth = {} } = useSelector((state: any) => state["user"]?.user);
  const [showLoader, setShowLoader] = useState(false);

  const options = [
    {
      id: "1",
      label: "Call",
      value: "CALL",
    },
    {
      id: "2",
      label: "SMS",
      value: "SMS",
    },
    {
      id: "3",
      label: "MMS",
      value: "MMS",
    },
    {
      id: "4",
      label: "FAX",
      value: "FAX",
    },
  ];

  const {
    register,
    watch,
    setValue,
    reset,
    formState: { errors },
    handleSubmit,
  } = useForm({
    defaultValues: {
      name: "",
      type: null,
      greetingFile: null,
    },
    resolver: yupResolver(initialData?.uuid ? editCallValidationSchema : CallValidationSchema),
  });

  const Upload = watch("greetingFile");
  useEffect(() => {
    if (initialData) {
      setValue("name", initialData?.name);
      setValue("type", {
        label: initialData?.service,
        value: initialData?.service,
      });
    }
  }, [initialData]);

  const { mutateAsync: insertRatesMutate } = useMutation({
    mutationKey: ["insertRates"],
    mutationFn: insertRates,
    onSuccess: () => {
      setShowLoader(false);
      queryClient.invalidateQueries({ queryKey: ["getRateList"] });
      showSuccessToast("Call Rates Added Successfully");
      dispatch(setCloseDrawer());
    },
    onError: () => {
      setShowLoader(false);
    },
  });

  const { mutateAsync: updateRatesMutate } = useMutation({
    mutationKey: ["updateRates"],
    mutationFn: updateRates,
    onSuccess: () => {
      setShowLoader(false);
      showSuccessToast("Call Rates Updated Successfully");
      queryClient.invalidateQueries({ queryKey: ["getRateList"] });
      dispatch(setCloseDrawer());
    },
    onError: () => {
      setShowLoader(false);
    },
  });
  const onSubmit = async (data) => {
    try {
      setShowLoader(true);
      const formData = new FormData();
      const { greetingFile, name, type } = data;

      if (greetingFile) {
        formData.append("file", greetingFile);
      }
      formData.append("name", name);
      formData.append("service", type?.value);

      if (initialData?.uuid) {
        const payload = {
          uuid: initialData?.uuid,
          name: name,
          service: type?.value,
        };
        await updateRatesMutate(payload);
      } else if (!initialData?.uuid) {
        await insertRatesMutate(formData);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setShowLoader(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 px-3 ">
      {showLoader && <FullPageLoader />}
      <div className={`flex flex-col gap-4`}>
        <div
          // className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
          className={`flex flex-col gap-4 h-[calc(100vh-7.5rem)] overflow-y-auto`}
        >
          <>
            <div className={`flex items-center justify-center bg-grey-100 flex-col gap-4 w-full p-4`}>
              <div className="flex w-full gap-2 ">
                <TextInput {...register("name")} error={errors?.name?.message} label={"Name"} placeholder={"Enter Name"} mainClasses={"w-full"} />
                <CustomSelect
                  label={"Service"}
                  options={options}
                  onChange={(value) => {
                    setValue("type", value, {
                      shouldValidate: true,
                    });
                  }}
                  value={watch("type")}
                  isSearch={false}
                  threshold={0}
                  disabled={initialData?.uuid ? true : false}
                  placeholder={"Select Service"}
                  extraClasses="bg-white"
                  error={errors?.type?.message}
                />
              </div>
              {!initialData?.uuid && (
                <div className="flex flex-col gap-2 w-full">
                  <div className={`flex justify-end w-full`}>
                    {errors?.greetingFile?.message && (
                      <Tooltip text={errors?.greetingFile?.message}>
                        <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                      </Tooltip>
                    )}
                  </div>
                  <label htmlFor="file-upload" className="flex flex-col items-center justify-center w-full  h-40 border-2 border-dashed border-grey-300 rounded-lg cursor-pointer bg-white hover:border-grey-400">
                    <div className="flex flex-col items-center">
                      <svg width="24" height="24" viewBox="0 0 24 24">
                        <path d="M11 15h2V9h3l-4-5-4 5h3z"></path>
                        <path d="M20 18H4v-7H2v7c0 1.103.897 2 2 2h16c1.103 0 2-.897 2-2v-7h-2v7z"></path>
                      </svg>
                      <p className="mt-2 font-medium text-grey-500">{"Upload File"}</p>
                      <small>Supported Format .csv, .xlsx</small>
                    </div>
                    <TextInput
                      label="Greeting File"
                      extraClasses="text-sm"
                      id="file-upload"
                      type="file"
                      mainClasses="hidden w-72 mb-6"
                      accept=".csv,.xlsx"
                      {...register("greetingFile")}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        setValue("greetingFile", file);
                      }}
                    />
                  </label>
                </div>
              )}

              {Upload ? (
                <div className="flex items-start w-full">
                  <div className="relative w-20 h-20">
                    <button
                      onClick={() => {
                        setValue("greetingFile", null);
                      }}
                      className={`text-white rounded-full flex absolute right-[-.5rem] hover:bg-red/80 bg-red  border  top-[-.5rem] cursor-pointer h-5 w-5`}
                    >
                      <CloseIcon className="h-full w-full p-1" />
                    </button>
                    <div className="flex flex-col">
                      <div className="border border-grey-400 flex items-center justify-center rounded-md">
                        <div className="h-20 w-20 flex items-center justify-center flex-col gap-1">
                          <ExcelIcon />
                          <span className="uppercase text-xs text-green-400 font-semibold">csv</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </>
          {initialData?.uuid ? null : (
            <a href="/RateCard.csv" download className="flex self-end justify-center">
              <button className="flex text-sm items-center justify-center gap-1">
                {" "}
                <Icon name="DownloadIcon" className="w-5 h-5" />
                Download CSV
              </button>
            </a>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <CommonButton
          submitText={"Cancel"}
          btnType="button"
          bgColor="bg-white"
          textColor="text-primary"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:text-[#009FC9]/80"
          onClick={() => {
            dispatch(setCloseDrawer());
            if (onClose) {
              onClose();
            }
          }}
        />
        <CommonButton submitText={initialData?.uuid ? "Update" : "Save"} btnType="submit" border="border-grey-500/30" textColor="text-white" bgColor="bg-[#009FC9]" extraClasses="cursor-pointer" hoverBgColor="hover:bg-[#009FC9]/80" onClick={() => handleSubmit(onSubmit)()} disabled={false} />
      </div>
    </div>
  );
};

export default CallRatesDrawer;
