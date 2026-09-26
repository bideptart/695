//@ts-nocheck
import { useState, useRef, useEffect } from "react";
import { useDispatch } from "react-redux";
import { useOutletContext } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CommonTable, CommonButton } from "@/components";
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

const PlanStatusMap = {
  PENDING: "text-yellow",
  EXPIRED: "text-red",
  ACTIVE: "text-green",
  INACTIVE: "text-orange",
};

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

  const columns = [
    // {
    //   header: "Date",
    //   accessor: "created_at",
    //   cell: (date) => (date ? formatDate(date) : "--"),
    // },F
    // {
    //   header: "Account No",
    //   accessor: "user",
    // },
    {
      header: "Name",
      accessor: "first_name",
      cell: (first_name, data) => `${first_name} ${data?.last_name}`,
    },
    {
      header: "Email",
      accessor: "email",
    },
    {
      header: "Phone",
      accessor: "phone",
    },
    // {
    //   header: "Virtual No",
    //   accessor: "did_number",
    // },
    {
      header: "Extension",
      accessor: "extension",
    },
    {
      header: "Role",
      accessor: "role",
    },
    {
      header: "Status",
      accessor: "status",
      cell: (val) => (
        <span className={`${PlanStatusMap[val]}`}>
          {" "}
          {val?.charAt(0).toUpperCase() + val?.slice(1).toLowerCase() || "---"}
        </span>
      ),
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
              width: "40%",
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
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex  justify-between">
        {isFilter && (
          <div className="flex gap-1">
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
        <div className="flex w-full justify-end gap-2">
          <Search
            placeholder="Search"
            inputClasses="h-full"
            extraClasses="h-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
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
            onClick={handleRefetchTableData}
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
            Icon={<Icon name="FilterLine" />}
            onClick={handleFilter}
          />
          <CommonButton
            submitText={"Add User"}
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            isIcon={true}
            Icon={<Icon name="AddIcon" />}
            onClick={handleAddMember}
          />
        </div>
      </div>
      <div>
        <CommonTable
          {...{
            queryKey: "companyMemberList",
            queryFn: companyMemberList,
            columns,
            filters,
            company_uuid: companyUUID,
            search,
          }}
          ref={tableRef}
        />
      </div>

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
    </section>
  );
};

export default Members;
