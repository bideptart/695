//@ts-nocheck
import { FC, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { CommonButton, CommonTable, Tab } from "@/components";
import { FormSelect, ConfirmationAlert, Dialog } from "@/Widgets";
import { showSuccessToast } from "@/Widgets/Toaster";
import { Icon } from "@/assets";
import { formatDate } from "@/utils";

import { approveRcsSender, listRcsSenders, rejectRcsSender } from "./action";
import { STATUS_BY_NAME, STATUS_CLASSES, STATUS_TABS } from "./constant";

const companyLabel = (row) => row?.company_name || row?.company_uuid || "—";

const DetailRow = ({ label, children }) => (
  <div className="flex gap-3 text-sm py-1.5">
    <div className="w-40 shrink-0 text-gray-500">{label}</div>
    <div className="text-gray-900 break-words min-w-0">{children}</div>
  </div>
);

/**
 * Platform Super Admin review queue for RCS sender registrations
 * (rcs-sender-super-admin-only.md) -- the RCS counterpart of
 * SmsCompliance, but a single resource (no per-resource tabs needed).
 * Approve here actually registers the sender with Infobip
 * (Api::Internal::RcsSendersController#approve on inbox-api's side) and
 * adopts whatever verdict Infobip returns; a still-"pending" result after
 * approving isn't a bug, it means Infobip hasn't reached a final verdict
 * yet (see infobip_sender_status in the detail view below).
 */
const RcsCompliance: FC = () => {
  const queryClient = useQueryClient();
  const tableRef = useRef(null);
  const [statusTab, setStatusTab] = useState("All");
  const [approveTarget, setApproveTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reviewTarget, setReviewTarget] = useState(null);

  const statusFilter = STATUS_BY_NAME[statusTab] || "all";
  const queryKey = `rcsCompliance:senders:${statusFilter}`;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
    tableRef?.current?.refetchTable?.();
  };

  const { mutate: mutateApprove, isPending: approving } = useMutation({
    mutationFn: (id) => approveRcsSender(id),
    onSuccess: () => {
      showSuccessToast("Sender submitted to Infobip — check its status below");
      setApproveTarget(null);
      setReviewTarget(null);
      invalidate();
    },
  });

  const { mutate: mutateReject, isPending: rejecting } = useMutation({
    mutationFn: ({ id, rejection_reason }) => rejectRcsSender({ id, rejection_reason }),
    onSuccess: () => {
      showSuccessToast("Rejected successfully");
      setRejectTarget(null);
      setRejectReason("");
      setReviewTarget(null);
      invalidate();
    },
  });

  const statusTabArray = STATUS_TABS.map((t) => ({
    id: t.id,
    name: t.name,
    cb: (name) => setStatusTab(name),
    error: "",
  }));

  const optionsAssigned = (props) => {
    const opts = [
      {
        id: 0,
        name: "Review",
        value: "review",
        icon: <Icon name="EyeLine" className="w-4 h-4 shrink-0" />,
        cb: (row) => setReviewTarget(row),
      },
    ];
    if (props?.status === "pending" || props?.status === "rejected") {
      opts.push({
        id: 1,
        name: "Approve",
        value: "approve",
        icon: <Icon name="DoneIcon" className="w-4 h-4 shrink-0" />,
        cb: (row) => setApproveTarget(row),
      });
    }
    if (props?.status === "pending" || props?.status === "approved") {
      opts.push({
        id: 2,
        name: "Reject",
        value: "reject",
        icon: <Icon name="CloseIcon" className="w-4 h-4 shrink-0 text-red-600" />,
        cb: (row) => {
          setRejectReason("");
          setRejectTarget(row);
        },
      });
    }
    return opts;
  };

  const columns = useMemo(
    () => [
      { header: "Brand", accessor: "brand_name" },
      { header: "Sender name", accessor: "sender_name" },
      {
        header: "Company",
        accessor: "company_name",
        cell: (_, props) => (
          <span className="flex flex-col text-left">
            <span>{companyLabel(props)}</span>
            {props?.company_name && props?.company_uuid ? (
              <span className="text-xs text-gray-400 font-mono">{props.company_uuid}</span>
            ) : null}
          </span>
        ),
      },
      {
        header: "Status",
        accessor: "status",
        cell: (_, props) => (
          <span className={STATUS_CLASSES[props?.status] || ""}>{props?.status || "—"}</span>
        ),
      },
      {
        header: "Infobip status",
        accessor: "infobip_sender_status",
        cell: (value) => value || "—",
      },
      {
        header: "Submitted",
        accessor: "submitted_at",
        cell: (value) => (value ? formatDate(value) : "—"),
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
    ],
    [],
  );

  return (
    <>
      <section className="w-full bg-white flex max-h-full">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col gap-3">
            <div className="flex flex-wrap gap-3 items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">RCS Compliance</h2>
                <p className="text-sm text-gray-500">
                  Approve or reject a company's submitted RCS (Infobip) sender registration.
                </p>
              </div>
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
                onClick={invalidate}
              />
            </div>
            <div className="max-w-md">
              <Tab tabArray={statusTabArray} tabName={statusTab} styleType="type1" />
            </div>
            <CommonTable
              key={queryKey}
              queryKey={queryKey}
              queryFn={(payload) =>
                listRcsSenders({
                  ...payload,
                  status: statusFilter === "all" ? undefined : statusFilter,
                })
              }
              columns={columns}
              ref={tableRef}
            />
          </div>
        </div>
      </section>

      <ConfirmationAlert
        show={!!approveTarget}
        onClose={() => setApproveTarget(null)}
        isLoading={approving}
        onConfirm={() => mutateApprove(approveTarget?.id)}
        message="Approve this RCS sender? This registers it with Infobip for real."
        btnText="Approve"
        variant="success"
      />

      <Dialog
        show={!!rejectTarget}
        title="Reject RCS sender"
        onClose={() => {
          setRejectTarget(null);
          setRejectReason("");
        }}
        onSubmit={() =>
          mutateReject({ id: rejectTarget?.id, rejection_reason: rejectReason.trim() })
        }
        onSubmitText={rejecting ? "Rejecting…" : "Reject"}
        isSubmitDisabled={!rejectReason.trim() || rejecting}
        mainClass="max-w-lg"
      >
        <p className="text-sm text-gray-600 mb-3">
          Provide a reason. The company will see this on their RCS Sender settings tab.
        </p>
        <textarea
          className="w-full border border-gray-300 rounded-lg p-3 text-sm min-h-[100px]"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Rejection reason"
        />
      </Dialog>

      {/* Hide review while reject/approve overlays are open — same reason
          SmsCompliance's equivalent dialog does this. */}
      <Dialog
        show={!!reviewTarget && !rejectTarget && !approveTarget}
        title="Review RCS sender"
        onClose={() => setReviewTarget(null)}
        hideSubmit={!(reviewTarget?.status === "pending" || reviewTarget?.status === "rejected")}
        onSubmitText="Approve"
        onSubmit={() => setApproveTarget(reviewTarget)}
        onCloseText="Close"
        mainClass="max-w-xl"
      >
        {reviewTarget ? (
          <div className="flex flex-col gap-1">
            <DetailRow label="Brand name">{reviewTarget.brand_name}</DetailRow>
            <DetailRow label="Sender name">{reviewTarget.sender_name || "—"}</DetailRow>
            <DetailRow label="Display name">{reviewTarget.display_name || "—"}</DetailRow>
            <DetailRow label="Description">{reviewTarget.description || "—"}</DetailRow>
            <DetailRow label="Region / billing / use case">
              {[reviewTarget.hosting_region, reviewTarget.billing_category, reviewTarget.use_case]
                .filter(Boolean)
                .join(" · ") || "—"}
            </DetailRow>
            <DetailRow label="Contact">
              {[reviewTarget.phone_number, reviewTarget.email_address, reviewTarget.website_url]
                .filter(Boolean)
                .join(" · ") || "—"}
            </DetailRow>
            <DetailRow label="Company">{companyLabel(reviewTarget)}</DetailRow>
            <DetailRow label="Company UUID">
              <span className="font-mono text-xs">{reviewTarget.company_uuid || "—"}</span>
            </DetailRow>
            <DetailRow label="Status">
              <span className={STATUS_CLASSES[reviewTarget.status] || ""}>{reviewTarget.status}</span>
            </DetailRow>
            <DetailRow label="Infobip status">
              {reviewTarget.infobip_sender_status || "—"}
            </DetailRow>
            <DetailRow label="Infobip agent ID">
              {reviewTarget.infobip_agent_id || "—"}
            </DetailRow>
            {reviewTarget.rejection_reason ? (
              <DetailRow label="Rejection reason">
                <span className="text-red-600">{reviewTarget.rejection_reason}</span>
              </DetailRow>
            ) : null}
            <DetailRow label="Submitted">
              {reviewTarget.submitted_at ? formatDate(reviewTarget.submitted_at) : "—"}
            </DetailRow>

            {(reviewTarget.status === "pending" || reviewTarget.status === "approved") && (
              <div className="mt-4">
                <CommonButton
                  btnType="button"
                  submitText="Reject with reason"
                  bgColor="bg-white"
                  border="border-red-500"
                  textColor="text-red-600"
                  hoverBgColor="hover:bg-red-50"
                  onClick={() => {
                    setRejectReason("");
                    setRejectTarget(reviewTarget);
                  }}
                />
              </div>
            )}
          </div>
        ) : null}
      </Dialog>
    </>
  );
};

export default RcsCompliance;
