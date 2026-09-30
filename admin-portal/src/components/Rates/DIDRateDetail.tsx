//@ts-nocheck
import { useState, FC, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { AddIcon, MenuDots, Pen, Refresh, TrashBin } from "../../assets/Icons";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import { deleteDIDRateDetails, DIDRateDetails, ratesList } from "./action";
import CommonTable from "../CommonTable";
import FormSelect from "../../Widgets/FormSelect";
import { formatDate } from "../../utils";
import AddDIDRate from "./AddDIDRate";
import { setOpenDrawer } from "../../services/redux/drawerSlice";
import ConfirmationAlert from "../../Widgets/ConfirmationDelete";
import SideDialog from "../../Widgets/SideDialog";
import { showSuccessToast } from "../../Widgets/Toaster";
import { typeOptions } from "./constant";

const DidRateDetail: FC = ({
  onClose = () => null,
  initialData = null,
  uuid = "",
}) => {
  const initialDataValues = initialData;
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const { auth = {} } = useSelector((state: any) => state["user"]?.user);
  const [showLoader, setShowLoader] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const tableRef = useRef(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isInitialData, setInitialData] = useState(initialData);
  const [submitButtonText, setSubmitButtonText] = useState("Insert DID rate");
  const [showInitialDataValues] = useState(initialData);
  const openDialog = () => setIsDialogOpen(true);
  const closeDialog = () => setIsDialogOpen(false);

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };
  const { mutate: mutateDeleteRateDetail, isPending: isEditDIDRatePending } =
    useMutation({
      mutationFn: deleteDIDRateDetails,
      onSuccess: (data) => {
        // setIsDialogOpen(false);
        setShowLoader(false);
        queryClient.invalidateQueries({ queryKey: ["getDIDRateDetailsList"] });
        showSuccessToast("DID rate  deleted successfully");
      },
      onError: () => {
        setShowLoader(false);
      },
    });
  const optionsAssigned = (props) => {
    const options = [
      {
        id: 2,
        name: "Edit",
        value: "edit",
        icon: <Pen />,
        cb: (initialData) => {
          setInitialData(initialData);
          setIsDialogOpen(true);
          setSubmitButtonText("Edit DID Rate");
        },
      },
      {
        id: 3,
        name: "Delete",
        value: "delete",
        icon: <TrashBin />,
        cb: (props) => {
          setShowDeleteConfirmation(props);
        },
      },
    ].filter(Boolean);

    return options;
  };

  const callColumns = [
    {
      header: "Dial Prefix",
      accessor: "dialprefix",
    },
    {
      header: "Billable",
      accessor: "is_billable",
      cell: (data) => (data === "Y" ? "Yes" : "No"),
    },
    {
      header: "Type",
      accessor: "type",
      cell: (data: string) =>
        typeOptions.find((item) => item?.label.includes(data))?.label,
    },
    {
      header: "DID Rate",
      accessor: "rate",
    },
    {
      header: "Call Rate",
      accessor: "call_rate",
    },
    {
      header: "Billing Block",
      accessor: "billingblock",
    },
    {
      header: "Progressive Block",
      accessor: "progressiveblock",
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, props) => {
        return (
          <span className="flex mt-2 text-center">
            <span className="text-secondary-900 hover:text-secondary-900/80">
              <FormSelect
                bgClasses="bg-none"
                extraClasses="border-0 shadow-none"
                btnMinWidth="min-w-1"
                padding="p-0"
                icon={<MenuDots className="rotate-90 w-4 h-4 ml-auto" />}
                options={optionsAssigned(props)}
                isActionDropdown={true}
                rowData={props}
              />
            </span>
          </span>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-3 px-3 pt-2">
      {showLoader && <FullPageLoader />}
      <div className={`flex flex-col gap-4`}>
        <div
          className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
        >
          <>
            <div
              className={`flex items-center justify-center flex-col gap-4 w-full p-2`}
            >
              <div className="flex justify-end  w-full gap-2">
                <CommonButton
                  btnType="button"
                  bgColor="bg-white"
                  border="border-[#009FC9]"
                  hoverBgColor="hover:bg-[#009FC9]/90"
                  textColor="text-[#009FC9]"
                  extraClasses="hover:text-white"
                  contentClasses="flex-row-reverse"
                  isIcon={true}
                  Icon={<Refresh className="w-5 h-5" />}
                  onClick={() => handleRefetchTableData()}
                />
                <CommonButton
                  submitText={"Add Rate"}
                  btnType="button"
                  bgColor="bg-primary"
                  border="border-[#009FC9]"
                  hoverBgColor="hover:bg-[#009FC9]/90"
                  textColor="text-white"
                  extraClasses="hover:text-white"
                  contentClasses="flex-row-reverse"
                  onClick={() => {
                    setIsDialogOpen(true);
                    setSubmitButtonText("Add DID Rate");
                    setInitialData({});
                  }}
                />
              </div>
              <CommonTable
                {...{
                  type: "did",
                  queryKey: "getDIDRateDetailsList",
                  queryFn: DIDRateDetails,
                  // service: "DID",
                  columns: callColumns,
                  global_search: null,
                  uuid: uuid,
                }}
                ref={tableRef}
              />
            </div>
          </>
        </div>
      </div>
      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        onConfirm={() => {
          mutateDeleteRateDetail({
            id: showDeleteConfirmation?.id,
            type: "did",
          });
          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure want to delete this did rate?`}
      />

      <SideDialog
        isOpen={isDialogOpen}
        onClose={closeDialog}
        title={submitButtonText}
        width="100%"
        isHeader={true}
        content={
          <AddDIDRate
            setIsDialogOpen={setIsDialogOpen}
            initialData={isInitialData}
            setInitialData={setInitialData}
            uuid={uuid}
          />
        }
      />
    </div>
  );
};

export default DidRateDetail;
