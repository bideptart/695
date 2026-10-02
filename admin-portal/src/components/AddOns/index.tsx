//@ts-nocheck
import { FC, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { ConfirmationAlert, FormSelect, Search } from "@/Widgets";
import { CommonButton, CommonTable } from "@/components";
import { Icon } from "../../assets";
import { addonList, changeAddonStatus, deleteAddon } from "./action";
import { showSuccessToast } from "@/Widgets/Toaster";
import UpsertAddOn from "./UpsertAddOn";
import { ADDON_STATUS } from "./constant";

/* Row actions, as data - the same shape and reasoning as
   Plans/index.tsx's rowActionsFor: pure, so it can be checked without a
   browser, and Activate/Deactivate only ever shows the one action that
   applies to the row's current status. */
export const rowActionsFor = (addon) => [
  { id: 1, name: "Edit", value: "edit", kind: "edit" },
  ...(addon?.status === ADDON_STATUS.ACTIVE ? [{ id: 2, name: "Deactivate", value: "deactivate", kind: "deactivate" }] : []),
  ...(addon?.status === ADDON_STATUS.DEACTIVE ? [{ id: 3, name: "Activate", value: "activate", kind: "activate" }] : []),
  { id: 4, name: "Delete", value: "delete", kind: "delete" },
];

const ROW_ACTION_ICONS = {
  edit: <Icon name="Pen" />,
  deactivate: <Icon name="CloseIcon" className="w-[17px] h-2.5 text-red" />,
  activate: <Icon name="Check" className="w-4 h-4 text-green" />,
  delete: <Icon name="TrashBin" />,
};

const AddOns: FC = () => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const tableRef = useRef(null);

  const { mutate: mutateChangeStatus } = useMutation({
    mutationFn: changeAddonStatus,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["addonList"] });
      showSuccessToast(data?.data?.message || "Add-on updated successfully");
    },
  });

  const { mutate: mutateDeleteAddon } = useMutation({
    mutationFn: deleteAddon,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["addonList"] });
      showSuccessToast(data?.data?.message || "Add-on deactivated successfully");
    },
  });

  const openDrawer = (initialData = null) => {
    dispatch(
      setOpenDrawer({
        content: (
          <UpsertAddOn
            drawerConfig={{ title: initialData ? "Edit add-on" : "Add add-on", width: "min(calc(100vw - 1rem), 64rem)" }}
            initialData={initialData}
          />
        ),
        header: false,
      }),
    );
  };

  const optionsAssigned = (props) => {
    const handlers = {
      edit: () => openDrawer(props),
      deactivate: () => mutateChangeStatus({ uuid: props?.uuid, status: ADDON_STATUS.DEACTIVE }),
      activate: () => mutateChangeStatus({ uuid: props?.uuid, status: ADDON_STATUS.ACTIVE }),
      delete: () => setShowDeleteConfirmation(props),
    };
    return rowActionsFor(props).map(({ kind, ...option }) => ({
      ...option,
      icon: ROW_ACTION_ICONS[kind],
      cb: handlers[kind],
    }));
  };

  const columns = [
    { header: "Name", accessor: "name" },
    { header: "Key", accessor: "addon_key" },
    {
      header: "Price",
      accessor: "price",
      cell: (_, data) => (
        <small>
          ${Number(data?.price ?? 0).toFixed(2)}
          {Number(data?.setup_fee) > 0 ? ` + $${Number(data.setup_fee).toFixed(2)} set-up` : ""}
        </small>
      ),
    },
    { header: "Per", accessor: "per" },
    {
      header: "Purchasable",
      accessor: "purchasable",
      cell: (_, data) => <small>{Number(data?.purchasable) === 1 ? "Yes" : "No - " + (data?.reason || "not sold here")}</small>,
    },
    {
      header: "Included on",
      accessor: "plan_overrides",
      cell: (_, data) => {
        const overrides = Array.isArray(data?.plan_overrides) ? data.plan_overrides : [];
        const included = overrides.filter((o) => o?.state === "INCLUDED").length;
        const blocked = overrides.filter((o) => o?.state === "NOT_AVAILABLE").length;
        if (!included && !blocked) return <small className="text-grey-600">Every plan, as an add-on</small>;
        return (
          <small>
            {included ? `${included} plan${included === 1 ? "" : "s"} free` : null}
            {included && blocked ? " · " : ""}
            {blocked ? `${blocked} plan${blocked === 1 ? "" : "s"} blocked` : null}
          </small>
        );
      },
    },
    {
      header: "Status",
      accessor: "status",
      cell: (status) => (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${status === "A" ? "bg-green/10 text-green" : "bg-grey-300 text-grey-700"}`}>
          <i className={`h-1.5 w-1.5 rounded-full ${status === "A" ? "bg-green" : "bg-grey-500"}`} />
          {status === "A" ? "Active" : "Inactive"}
        </span>
      ),
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, props) => (
        <span className="flex mt-2 text-center">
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
      ),
    },
  ];

  return (
    <>
      <section className="min-h-full w-full bg-canvas">
        <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-6 sm:px-6">
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[24px] font-semibold tracking-tight text-secondary">Add-ons</h1>
              <p className="mt-1 max-w-[70ch] text-[13px] text-grey-700">
                What a company can buy on top of its plan. Price, unit and which plans include it free live here; the billing
                add-ons screen and the purchase flow read it live.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Search placeholder="Search add-ons" onChange={(e) => setSearch(e.target.value)} value={search} />
              <CommonButton submitText="Add add-on" onClick={() => openDrawer(null)} bgColor="bg-primary" textColor="text-white" />
            </div>
          </header>

          <CommonTable
            {...{ queryKey: "addonList", queryFn: addonList, columns, search }}
            ref={tableRef}
          />
        </div>
      </section>

      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        onConfirm={() => {
          mutateDeleteAddon(showDeleteConfirmation?.uuid);
          setShowDeleteConfirmation(null);
        }}
        btnText="Delete"
        message={`Deactivate "${showDeleteConfirmation?.name}"? It stops appearing on the billing add-ons screen and cannot be bought again; companies who already hold it keep it.`}
      />
    </>
  );
};

export default AddOns;
