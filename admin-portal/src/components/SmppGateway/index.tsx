//@ts-nocheck
import { FC, useState, useRef } from "react";
import { useDispatch } from "react-redux";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { CommonButton, CommonTable } from "@/components";
import { FormSelect, ConfirmationAlert } from "@/Widgets";
import { deleteSmppGateway, getSmppGateways, getSmppGatewayStatus } from "./action";
import { showSuccessToast } from "@/Widgets/Toaster";
import UpsertSmppGateway from "./UpsertSmppGateway";
import { setCloseDrawer, setOpenDrawer } from "@/services/redux/drawerSlice";
import { Icon } from "@/assets";
import { SYNC_STATUS_CLASSES, SYNC_STATUS_LABEL } from "./constant";

// Platform-admin SMPP gateway list (smpp-gateway-management-
// implementation-plan.md). Global infra, same shape as Carrier -- no
// company/tenant filter anywhere on this page, since SmppGateway isn't
// tenant-scoped on the inbox-api side either (see that model's own
// header comment).
const SmppGateway: FC = () => {
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const tableRef = useRef(null);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);

  // Live runtime state (mcm-repos/smpp-gateway's own GET /status),
  // joined onto the table rows below by id -- separate query from the
  // list itself, per Api::Internal::SmppGatewaysController#status's own
  // header comment on why the two aren't merged server-side.
  const { data: statusData } = useQuery({
    queryKey: ["getSmppGatewayStatus"],
    queryFn: getSmppGatewayStatus,
    select: (data) => data?.data?.result ?? data?.result ?? {},
    refetchInterval: 15000,
  });

  const { mutate: mutateDeleteGateway, isPending: isPendingDelete } = useMutation({
    mutationFn: deleteSmppGateway,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["getSmppGateways"] });
      showSuccessToast("SMPP gateway deleted successfully");
      dispatch(setCloseDrawer());
    },
  });

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
    queryClient.invalidateQueries({ queryKey: ["getSmppGatewayStatus"] });
  };

  const handleUpsert = (initialData = null) => {
    dispatch(
      setOpenDrawer({
        content: (
          <UpsertSmppGateway
            drawerConfig={{
              title: initialData ? "Edit SMPP Gateway" : "Add SMPP Gateway",
              width: "50%",
              titleExtraClass: "text-2xl",
            }}
            initialData={initialData}
          />
        ),
        header: true,
      })
    );
  };

  const optionsAssigned = (props) => {
    return [
      {
        id: 2,
        name: "Edit",
        value: "edit",
        icon: <Icon name="Pen" />,
        cb: (initialData) => handleUpsert(initialData),
      },
      {
        id: 3,
        name: "Delete",
        value: "delete",
        icon: <Icon name="TrashBin" />,
        cb: (props) => setShowDeleteConfirmation(props),
      },
    ];
  };

  const columns = [
    { header: "Name", accessor: "name" },
    {
      header: "Host",
      accessor: "host",
      cell: (_, props) => `${props?.host}:${props?.port}`,
    },
    { header: "System ID", accessor: "system_id" },
    { header: "Bind Type", accessor: "bind_type" },
    {
      header: "Enabled",
      accessor: "enabled",
      cell: (_, props) => (props?.enabled ? "Yes" : "No"),
    },
    {
      header: "Sync Status",
      accessor: "sync_status",
      cell: (_, props) => (
        <span className={SYNC_STATUS_CLASSES[props?.sync_status] || ""}>
          {SYNC_STATUS_LABEL[props?.sync_status] || props?.sync_status}
        </span>
      ),
    },
    {
      header: "Runtime State",
      accessor: "runtime_state",
      cell: (_, props) => {
        const state = statusData?.[String(props?.id)];
        return state?.state || "—";
      },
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
                icon={<Icon name="MenuDots" className="rotate-90 w-4 h-4 ml-auto" />}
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
    <>
      <section className="w-full bg-white flex max-h-full">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col">
            <div className="flex flex-col pb-2 gap-3">
              <div className="flex w-full justify-end">
                <div className="flex gap-2">
                  <CommonButton
                    submitText={"Add"}
                    btnType="button"
                    bgColor="bg-white"
                    border="border-[#009FC9]"
                    hoverBgColor="hover:bg-[#009FC9]/90"
                    textColor="text-[#009FC9]"
                    extraClasses="hover:text-white"
                    contentClasses="flex-row-reverse"
                    isIcon={true}
                    Icon={<Icon name="AddIcon" />}
                    onClick={() => handleUpsert()}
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
                    onClick={() => handleRefetchTableData()}
                  />
                </div>
              </div>
            </div>
            <CommonTable
              {...{
                queryKey: "getSmppGateways",
                queryFn: getSmppGateways,
                columns,
              }}
              ref={tableRef}
            />
          </div>
        </div>
      </section>
      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPendingDelete}
        onConfirm={() => {
          mutateDeleteGateway(showDeleteConfirmation?.id);
          setShowDeleteConfirmation(null);
        }}
        message={`Are you sure you want to delete this SMPP gateway?`}
      />
    </>
  );
};

export default SmppGateway;
