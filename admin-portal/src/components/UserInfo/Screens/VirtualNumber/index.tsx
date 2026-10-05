//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/assets";
import { Search } from "@/Widgets";
import { CommonButton } from "@/components";
import { Filter, Hash, RefreshCw } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { numberWords } from "@/components/BackOffice/words";
import { Pill } from "@/components/BackOffice/Pill";
import { TabFrame, ToolButton, DayCell, TextCell, NotSent } from "../../TabFrame";
import { DID_NUMBER_FILTER_FIELDS } from "@/constants";
import { deleteVirtualNumber, getVirtualNumbers } from "../../action";
import { FormSelect, ConfirmationAlert } from "@/Widgets";
import { showSuccessToast } from "@/Widgets/Toaster";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";

const VirtualNumber = () => {
  const queryClient = useQueryClient();
  const { companyUUID } = useOutletContext();
  const [search, setSearch] = useState<string>("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const { mutate, isPending } = useMutation({
    mutationFn: deleteVirtualNumber,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["virtualNumber"] });
      showSuccessToast(
        data?.data?.message || "Virtual number deleted successfully"
      );
      setShowDeleteConfirmation(null);
    },
  });

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
  };

  const handleReset = () => {
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const optionsAssigned = [
    {
      id: 1,
      name: "Delete",
      value: "delete",
      icon: <Icon name="TrashBin" />,
      cb: (props) => {
        setShowDeleteConfirmation(props);
      },
    },
  ];

  /* What kind of number, said in words; nothing guessed where the answer is silent. */
  const TYPE_WORDS = { L: "Local", M: "Mobile", T: "Toll free" };

  const callColumns = [
    {
      header: "Number",
      accessor: "did_number",
      cell: (val, data) => (
        <span className="flex min-w-0 flex-col leading-5">
          <span className="whitespace-nowrap tabular-nums text-[13px] font-semibold text-secondary">{numberWords(val) ?? <NotSent />}</span>
          {data?.did_country ? <span className="truncate text-[12px] leading-4 text-grey-700">{data.did_country}</span> : null}
        </span>
      ),
    },
    {
      header: "Type",
      accessor: "did_type",
      cell: (val) => (TYPE_WORDS[val] ? <TextCell value={TYPE_WORDS[val]} /> : <NotSent />),
    },
    {
      header: "Assigned to",
      accessor: "user_details",
      cell: (_, props) => {
        const name = [props?.user_details?.first_name, props?.user_details?.last_name].filter(Boolean).join(" ");
        return name ? <TextCell value={name} strong /> : <NotSent>Nobody</NotSent>;
      },
    },
    {
      header: "Site",
      accessor: "site_data",
      cell: (_, _val) => <TextCell value={_val?.site_data?.name} />,
    },
    {
      header: "Bought",
      accessor: "buy_date",
      cell: (val) => <DayCell value={val} />,
    },
    {
      header: "Renews",
      accessor: "renewal_date",
      cell: (val) => <DayCell value={val} />,
    },
    {
      header: "Billing",
      accessor: "type",
      cell: (_, _val) =>
        _val?.type === "P" ? <Pill tone="blue">Paid</Pill> : _val?.type ? <Pill tone="slate">Free</Pill> : <NotSent />,
    },
    {
      header: "Forwarding",
      accessor: "forward_call_actions",
      cell: (_, data) => (data?.forward_call_actions ? <Pill tone="green">Forwarded</Pill> : <NotSent>Not forwarded</NotSent>),
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, props) => {
        return (
          <span className="flex text-center">
            <span className="text-secondary-900 hover:text-secondary-900/80">
              <FormSelect
                bgClasses="bg-none"
                extraClasses="border-0 shadow-none"
                btnMinWidth="min-w-1"
                padding="p-0"
                icon={
                  <Icon name="MenuDots" className="rotate-90 w-4 h-4 ml-auto" />
                }
                options={optionsAssigned}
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
    <TabFrame
      icon={Hash}
      title="Virtual numbers"
      description="The numbers this company holds, who answers them and when they renew"
      testId="company-numbers"
      tools={
        <>
          <Search
            placeholder="Search numbers"
            inputClasses="h-full"
            mainClasses="min-w-0 max-sm:basis-full"
            extraClasses="h-9 w-56 max-sm:w-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
          />
          <ToolButton icon={RefreshCw} label="Refresh" onClick={handleRefetchTableData} />
          <ToolButton icon={Filter} label="Filters" pressed={isFilter} onClick={handleFilter} />
        </>
      }
    >
      {isFilter && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CommonFilter
            fields={DID_NUMBER_FILTER_FIELDS}
            ref={filterRef}
            onFilterChange={handleFilterChange}
          />
          <CommonButton
            submitText={"Reset"}
            btnType="button"
            bgColor="bg-white"
            border="border-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-primary"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            onClick={handleReset}
          />
        </div>
      )}
      <ResponsiveTable
        {...{
          queryKey: "virtualNumber",
          queryFn: getVirtualNumbers,
          columns: callColumns,
          filters,
          company_uuid: companyUUID,
          search,
        }}
        cardsLabel="Virtual numbers"
        cardsTestId="number-cards"
        ref={tableRef}
      />

      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPending}
        onConfirm={() => {
          mutate(showDeleteConfirmation?.uuid);
        }}
        message={`Are you sure want to delete this virtual number?`}
      />
    </TabFrame>
  );
};

export default VirtualNumber;
