//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/assets";
import { Search, FormSelect, ConfirmationAlert } from "@/Widgets";
import { CommonButton } from "@/components";
import { Building2, Filter, RefreshCw } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { TabFrame, ToolButton, TextCell } from "../../TabFrame";
import { deleteSite, getCompaniesSites, getVirtualNumbers } from "../../action";
import { showSuccessToast } from "@/Widgets/Toaster";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { SITE_FILTER } from "@/constants";

const Site = () => {
  const queryClient = useQueryClient();
  const { companyUUID } = useOutletContext();
  const [search, setSearch] = useState<string>("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const filterRef = useRef(null);
  const tableRef = useRef(null);
  const { mutate, isPending } = useMutation({
    mutationFn: deleteSite,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["getCompaniesSites"] });
      showSuccessToast(data?.data?.message || "Site deleted successfully");
      setShowDeleteConfirmation(null);
    },
  });

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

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
    // {
    //   id: 1,
    //   name: "Edit",
    //   value: "edit",
    //   icon: <Icon name="Pen" />,
    //   cb: (initialData) => {},
    // },
    {
      id: 2,
      name: "Delete",
      value: "delete",
      icon: <Icon name="TrashBin" />,
      cb: (props) => {
        setShowDeleteConfirmation(props);
      },
    },
  ];

  const callColumns = [
    {
      header: "Name",
      accessor: "name",
      cell: (value) => <TextCell value={value} strong />,
    },
    {
      header: "Address",
      accessor: "address",
      cell: (value) => <TextCell value={value} />,
    },
    {
      header: "City",
      accessor: "city",
      cell: (value) => <TextCell value={value} />,
    },
    {
      header: "State",
      accessor: "state",
      cell: (value) => <TextCell value={value} />,
    },
    {
      header: "Country",
      accessor: "country",
      cell: (value) => <TextCell value={value} />,
    },
    {
      header: "Postal code",
      accessor: "postal_code",
      cell: (value) => <TextCell value={value} />,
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
      icon={Building2}
      title="Sites"
      description="The places this company works from"
      testId="company-sites"
      tools={
        <>
          <Search
            placeholder="Search sites"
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
            fields={SITE_FILTER}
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
          queryKey: "getCompaniesSites",
          queryFn: getCompaniesSites,
          columns: callColumns,
          filters,
          company_uuid: companyUUID,
          search,
        }}
        cardsLabel="Sites"
        cardsTestId="site-cards"
        ref={tableRef}
      />

      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPending}
        onConfirm={() => {
          mutate(showDeleteConfirmation?.uuid);
        }}
        message={`Are you sure want to delete this site?`}
      />
    </TabFrame>
  );
};

export default Site;
