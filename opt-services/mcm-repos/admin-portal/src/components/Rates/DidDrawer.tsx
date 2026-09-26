//@ts-nocheck
import { useState, FC, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useDispatch, useSelector } from "react-redux";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CloseIcon, ExcelIcon, NoticeLine } from "@/assets/Icons";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { FullPageLoader, Tooltip, CommonButton, TextInput } from "@/components";
import { showSuccessToast } from "@/Widgets/Toaster";
import { insertRates, updateRates } from "./action";
import { DIDValidationSchema, editDIDValidationSchema } from "./schema";
import { Icon } from "@/assets";

const DidRatesDrawer: FC = ({ onClose = () => null, initialData = null }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const { auth = {} } = useSelector((state: any) => state["user"]?.user);
  const [showLoader, setShowLoader] = useState(false);

  const options = [
    {
      id: "1",
      label: "Buy",
      value: "buy",
    },
    {
      id: "2",
      label: "Sell",
      value: "sell",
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
      greetingFile: null,
    },
    resolver: yupResolver(
      initialData?.uuid ? editDIDValidationSchema : DIDValidationSchema
    ),
  });

  const Upload = watch("greetingFile");

  useEffect(() => {
    if (initialData) {
      setValue("name", initialData?.name);
    }
  }, [initialData]);

  const { mutateAsync: insertDIDRatesMutate } = useMutation({
    mutationKey: ["insertDIDRates"],
    mutationFn: insertRates,
    onSuccess: () => {
      setShowLoader(false);
      showSuccessToast("DID Rates Added Successfully");
      queryClient.invalidateQueries({ queryKey: ["getRateList"] });
      dispatch(setCloseDrawer());
    },
    onError: () => {
      setShowLoader(false);
    },
  });
  const { mutateAsync: updateDIDRates } = useMutation({
    mutationKey: ["updateDIDRates"],
    mutationFn: updateRates,
    onSuccess: () => {
      setShowLoader(false);
      queryClient.invalidateQueries({ queryKey: ["getRateList"] });
      showSuccessToast("DID Rates Updated Successfully");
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
      const { greetingFile, name } = data;

      formData.append("name", name);
      formData.append("service", "DID");
      formData.append("type", "Sell");
      if (greetingFile) {
        formData.append("csv_file", greetingFile);
      }
      if (initialData?.uuid) {
        const payload = {
          uuid: initialData?.uuid,
          name: name,
          type: "Sell",
          service: "DID",
        };
        await updateDIDRates(payload);
      } else if (!initialData?.uuid) {
        await insertDIDRatesMutate(formData);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setShowLoader(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 px-3 pt-2">
      {showLoader && <FullPageLoader />}
      <div className={`flex flex-col gap-4`}>
        <div
          className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
        >
          <>
            <div
              className={`flex items-center justify-center bg-grey-100 flex-col gap-2 w-full p-4`}
            >
              <div className="flex w-full gap-2 ">
                <TextInput
                  {...register("name")}
                  error={errors?.name?.message}
                  label={"Name"}
                  placeholder={"Name"}
                  mainClasses={"w-full"}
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
                  <label
                    htmlFor="file-upload"
                    className="flex flex-col items-center justify-center w-full  h-40 border-2 border-dashed border-grey-300 rounded-lg cursor-pointer bg-white hover:border-grey-400"
                  >
                    <div className="flex flex-col items-center">
                      <svg width="24" height="24" viewBox="0 0 24 24">
                        <path d="M11 15h2V9h3l-4-5-4 5h3z"></path>
                        <path d="M20 18H4v-7H2v7c0 1.103.897 2 2 2h16c1.103 0 2-.897 2-2v-7h-2v7z"></path>
                      </svg>
                      <p className="mt-2 font-medium text-sm text-grey-500">
                        {"Upload File"}
                      </p>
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
                      <Icon name="CloseIcon" className="h-full w-full" />
                    </button>
                    <div className="flex flex-col">
                      <div className="border border-grey-400 flex items-center justify-center rounded-md">
                        <div className="h-20 w-20 flex items-center justify-center flex-col gap-1">
                          <Icon name="ExcelIcon" />
                          <span className="uppercase text-xs text-green-400 font-semibold">
                            csv
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </>
          <a
            href="/DIDRateCard.csv"
            download
            className="flex self-end justify-center"
          >
            <button className="flex text-sm items-center justify-center gap-1">
              {" "}
              <Icon name="DownloadIcon" className="w-5 h-5" />
              Download CSV
            </button>
          </a>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <CommonButton
          submitText={"Cancel"}
          btnType="button"
          bgColor="bg-white"
          textColor="text-[#009FC9]"
          hoverBgColor="hover:text-[#009FC9]/80"
          onClick={() => {
            if (onClose) {
              onClose();
            } else {
              dispatch(setCloseDrawer());
            }
          }}
        />
        <CommonButton
          submitText={initialData?.uuid ? "Update" : "Save"}
          btnType="submit"
          border="border-grey-500/30"
          textColor="text-white"
          bgColor="bg-primary"
          hoverBgColor="hover:bg-[#009FC9]/80"
          onClick={() => handleSubmit(onSubmit)()}
          disabled={false}
        />
      </div>
    </div>
  );
};

export default DidRatesDrawer;
