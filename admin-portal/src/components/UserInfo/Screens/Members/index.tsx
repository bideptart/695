//@ts-nocheck
import { useState, useRef, useEffect } from "react";
import { useDispatch } from "react-redux";
import { useOutletContext } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CommonButton } from "@/components";
import { Filter, Plus, RefreshCw, UsersRound } from "lucide-react";
import ResponsiveTable from "@/components/BackOffice/ResponsiveTable";
import { TabFrame, ToolButton, PersonCell, StatusCell, TextCell } from "../../TabFrame";
import { Icon } from "@/assets";
import { dropdownDateInitialVal } from "@/constants";
import { formatDate } from "@/utils";
import { setCloseDrawer, setOpenDrawer } from "@/services/redux/drawerSlice";
import AddMemberDrawer from "./AddMemberDrawer";
import { companyMemberList } from "../../action";
import {
  activateDeactivateUserCompany,
  deleteDIDNumber,
  LoginUser,
} from "../../../DIDNumber/action";
import { showSuccessToast } from "@/Widgets/Toaster";
import { STATUS } from "../../../Company/constant";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { Search, DateDropdown, FormSelect, ConfirmationAlert } from "@/Widgets";

// PENDING','EXPIRED','ACTIVE','INACTIVE'

const Members = () => {
  const { companyUUID } = useOutletContext();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState<string>("");
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const dispatch = useDispatch();
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const [dropdownVal, setDropdownVal] = useState(dropdownDateInitialVal);

  const { mutate: mutateStatus, isPending: isPendingMutate } = useMutation({
    mutationFn: activateDeactivateUserCompany,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["companyMemberList"] });
      showSuccessToast(data?.message || "Status updated successfully");
      dispatch(setCloseDrawer());
    },
  });
  // const { mutate: mutateLogin, isPending: isPendingLogin } = useMutation({
  //   mutationFn: LoginUser,
  //   onSuccess: (data) => {
  //     //console.log(data);
  //     const value = { ...data };
  //     //console.log({ value });
  //     // queryClient.invalidateQueries({ queryKey: ["companyMemberList"] });
  //     showSuccessToast(data?.message || "Status updated successfully");
  //   },
  // });
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const handleChangeUserStatus = (data) => {
    mutateStatus(data);
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
  };
  const handleReset = () => {
    setDropdownVal(dropdownDateInitialVal);
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const filterFields = [
    {
      type: "text",
      key: "user_name",
      placeholder: "Enter  name",
      mainClasses: "w-full min-w-44",
    },
  ];

  const optionsAssigned = (props) => {
    const options = [
      {
        id: 1,
        name: "Activate",
        value: "ACTIVE",
        cb: () => {
          handleChangeUserStatus({
            type: "member",
            action: "ACTIVE",
            uuid: props?.uuid,
          });
        },
      },
      {
        id: 2,
        name: "Deactivate",
        value: "INACTIVE",
        // icon: <Icon name="UsersGroup" />,
        cb: () => {
          handleChangeUserStatus({
            type: "member",
            action: "INACTIVE",
            uuid: props?.uuid,
          });
        },
      },
      // {
      //   id: 3,
      //   name: "Expire",
      //   value: "EXPIRED",
      //   // icon: <Icon name="UsersGroup" />,
      //   cb: () => {
      //     handleChangeUserStatus({
      //       type: "member",
      //       action: "EXPIRED",
      //       uuid: props?.uuid,
      //     });
      //   },
      // },
      // {
      //   id: 4,
      //   name: "Pending",
      //   value: "PENDING",
      //   // icon: <Icon name="UsersGroup" />,
      //   cb: () => {
      //     handleChangeUserStatus({
      //       type: "member",
      //       action: "PENDING",
      //       uuid: props?.uuid,
      //     });
      //   },
      // },
    ].filter(
      (item, index) => item.value.toLowerCase() != props?.status?.toLowerCase()
    );

    return options;
  };

  /* Who each user is - their name over their e-mail - then how they are
     reached, what they may do and whether they may sign in. The answer
     carries no direct number for a user (see the report), only a phone. */
  const columns = [
    {
      header: "User",
      accessor: "first_name",
      cell: (first_name, data) => <PersonCell first={first_name} last={data?.last_name} email={data?.email} />,
    },
    {
      header: "Role",
      accessor: "role",
      cell: (role) => <TextCell value={typeof role === "string" ? role.charAt(0).toUpperCase() + role.slice(1).toLowerCase() : role} />,
    },
    {
      header: "Status",
      accessor: "status",
      cell: (val) => <StatusCell value={val} />,
    },
    {
      header: "Extension",
      accessor: "extension",
      cell: (val) => <TextCell value={val} />,
    },
    {
      header: "Phone",
      accessor: "phone",
      cell: (val) => <TextCell value={val} />,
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

  const handleAddMember = () => {
    dispatch(
      setOpenDrawer({
        content: (
          <AddMemberDrawer
            drawerConfig={{
              title: `${"Create User"}`,
              width: "min(calc(100vw - 1rem), max(40%, 34rem))",
              titleExtraClass: "text-lg!",
            }}
          />
        ),
        header: true,
      })
    );
  };

  useEffect(() => {
    if (dropdownVal?.value && isFilter) {
      setFilters((prev) => {
        const existingIndex = prev.findIndex((filter) => filter.key === "date");

        if (existingIndex !== -1) {
          return prev.map((filter, index) =>
            index === existingIndex
              ? {
                ...filter,
                value: dropdownVal.value,
                filter_type: dropdownVal.date_type,
              }
              : filter
          );
        } else {
          return [
            ...prev,
            {
              key: "date",
              value: dropdownVal.value,
              filter_type: dropdownVal.date_type,
            },
          ];
        }
      });
    }
  }, [dropdownVal?.value]);

  return (
    <TabFrame
      icon={UsersRound}
      title="Users"
      description="Everyone who can sign in to this company"
      testId="company-members"
      tools={
        <>
          <Search
            placeholder="Search users"
            inputClasses="h-full"
            mainClasses="min-w-0 max-sm:basis-full"
            extraClasses="h-9 w-56 max-sm:w-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
          />
          <ToolButton icon={RefreshCw} label="Refresh" onClick={handleRefetchTableData} />
          <ToolButton icon={Filter} label="Filters" pressed={isFilter} onClick={handleFilter} />
          <ToolButton icon={Plus} label="Add user" primary onClick={handleAddMember} />
        </>
      }
    >
      {isFilter && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CommonFilter
            fields={filterFields}
            ref={filterRef}
            onFilterChange={handleFilterChange}
          />
          <DateDropdown
            {...{
              dropdownVal,
              setDropdownVal,
            }}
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
          queryKey: "companyMemberList",
          queryFn: companyMemberList,
          columns,
          filters,
          company_uuid: companyUUID,
          search,
        }}
        cardsLabel="Users"
        cardsTestId="member-cards"
        ref={tableRef}
      />

      {/* <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPendingDelete}
        onConfirm={() => {
          mutateDeleteDIDNumber(showDeleteConfirmation?.uuid);
          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure want to delete this user?`}
      /> */}
    </TabFrame>
  );
};

export default Members;
