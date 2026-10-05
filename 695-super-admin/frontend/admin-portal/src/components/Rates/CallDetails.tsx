//@ts-nocheck
import { Fragment, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Chevron, MenuDots, Pen, Refresh, TrashBin } from "@/assets/Icons";
import { formatDate } from "@/utils";
import { FormSelect, Search, ConfirmationAlert } from "@/Widgets";
import { useDispatch } from "react-redux";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import Spinner from "@/components/Spinner";
import CommonButton from "../CommonButton";
import CommonTable from "../CommonTable";
import {
  countriesList,
  deleteCallRateDestination,
  deleteCallRateDetails,
  destinationList,
  networkList,
  networkListCall,
  ratesList,
} from "./action";
import AddCallRate from "./AddCallRate";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { RATE_CALL_TYPE_FILTER, RATE_CARD_FILTER_FIELDS } from "@/constants";
import { UpdateRates } from "./updateRates";

const CallDetails = () => {
  const queryClient = useQueryClient();
  const tableRef = useRef(null);
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const location = useLocation();
  const filterRef = useRef(null);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [showUpdateBox, setShowUpdateBox] = useState<boolean>(false);

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };
  const data = location.state || {};
  const tableUuid = location.pathname.split("/").at(-1);

  const [search, setSearch] = useState("");
  const [searchRateCard, setSearchRateCard] = useState({
    countriesSearch: "",
    networkSearch: "",
  });
  const [rateCardDetails, setRateCardDetails] = useState({
    showNetworks: {},
    showCountry: {},
  });
  const [callRateDetailsData, setCallRateDetailsData] = useState([]);

  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState({ open: false, id: null });
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };





  const {
    mutate: mutateDeleteCallRateDetails,
    isPending: isDeleteCallRateDestination,
  } = useMutation({
    mutationKey: ["deleteCallRateDetails"],
    mutationFn: deleteCallRateDestination,
    onSuccess: () => {
      showSuccessToast("Call Rate Deleted Successfully");
      queryClient.invalidateQueries({ queryKey: ["destinationLists"] });
    },
  });
  const handleAddCallRate = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddCallRate
            drawerConfig={{
              title: "Add Call rate",
              width: "50%",
            }}
            isEdit={false}
            initialData={null}
            service={data?.intialata?.service}
          />
        ),
        header: true,
      })
    );
  };

  const optionsAssigned = (props) => {
    const options = [
      {
        id: 1,
        name: "Edit",
        value: "edit",
        icon: <Pen />,
        cb: (initialData) => {
          dispatch(
            setOpenDrawer({
              content: (
                <AddCallRate
                  drawerConfig={{
                    title: "Update Call rate",
                    width: "50%",
                  }}
                  initialData={initialData}
                  isEdit={true}
                  service={data?.intialata?.service}
                />
              ),
              header: true,
            })
          );
        },
      },
      {
        id: 2,
        name: "Delete",
        value: "delete",
        icon: <TrashBin />,
        cb: (props) => {
          setShowDeleteConfirmation({
            open: true, id: props
          });
        },
      },
    ].filter(Boolean);

    return options;
  };

  const callColumns = [
    {
      header: "Destination",
      accessor: "destination",
    },
    {
      header: "Dial Prefix",
      accessor: "dialprefix",
    },
    {
      header: "Service Type",
      // accessor: "progressiveblock",
      cell: (_, props) => {
        return (
          <span className="flex mt-2 text-center">
            {data?.intialata?.service}
          </span>
        );
      },
    },
    {
      header: "Call Type",
      accessor: "type",

    },
    {
      header: "Rate",
      accessor: "rate",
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
    <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col h-full">
      <div className="px-3 flex flex-col h-full">
        <div className="py-3 gap-6 flex flex-col">
          <div className="flex justify-between items-center">
            <h5 className="font-semibold">Rate Card Details</h5>
            <CommonButton
              btnType="button"
              bgColor="bg-white"
              border="border-[#009FC9]"
              hoverBgColor="hover:bg-[#009FC9]/90"
              textColor="text-[#009FC9]"
              extraClasses="hover:text-white"
              contentClasses="flex-row-reverse"
              submitText="Back"
              isIcon={true}
              Icon={<Chevron className="w-5 h-5 rotate-90" />}
              onClick={() => navigate("/rates")}
            />
          </div>
        </div>
        <div className="flex gap-3 h-[calc(100%_-_4rem)]">

          <div className="w-full border border-grey-300 pt-2 rounded-lg gap-2 flex flex-col">
            <div className="px-2">
              <div className="rounded-lg py-2 px-3 flex items-end justify-end">
                <div className="flex gap-1 w-full justify-end">
                  <CommonFilter
                    fields={RATE_CALL_TYPE_FILTER}
                    ref={filterRef}
                    onFilterChange={handleFilterChange}
                  />
                  <Search onChange={(e) => setSearch(e.target.value)} />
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
                    onClick={handleRefetchTableData}
                  />
                  <CommonButton
                    btnType="button"
                    submitText="Add Rate"
                    contentClasses="whitespace-nowrap"
                    onClick={handleAddCallRate}
                  />
                  <CommonButton
                    btnType="button"
                    submitText="Update Rates"
                    contentClasses="whitespace-nowrap"
                    onClick={() => setShowUpdateBox(!showUpdateBox)}
                  />
                </div>

              </div>
              {showUpdateBox ? (
                <div className="border border-gray-400 p-[10px] rounded-[10px] m-1">
                  <h3 className="font-bold m-1">Update Rates</h3>
                  <UpdateRates service={data?.intialata?.service} />
                </div>
              ) : null}

            </div>
            <CommonTable
              {...{
                queryKey: "destinationLists",
                queryFn: destinationList,
                ratecard_uuid: tableUuid,
                service: data?.intialata?.service,
                columns: callColumns,
                search: search,
                filters,
                paginationClass: "px-3",
                mainPaginationClass: "sticky z-[49]",
              }}
              ref={tableRef}
            />
          </div>
        </div>
      </div>
      <ConfirmationAlert
        show={!!showDeleteConfirmation?.open}
        onClose={() => setShowDeleteConfirmation({ open: false, id: null })}
        onConfirm={() => {
          mutateDeleteCallRateDetails({ id: showDeleteConfirmation?.id?.id, service: data?.intialata?.service });
          setShowDeleteConfirmation({ open: false, id: null });
        }}
        message={`Are you sure want to delete this rate?`}
      />
    </div>
  );
};

export default CallDetails;
