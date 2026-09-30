//@ts-nocheck
import { FC, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { CommonButton, CommonTable, Tab } from "@/components";
import { FormSelect, ConfirmationAlert, Dialog } from "@/Widgets";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { Icon } from "@/assets";
import { formatDate } from "@/utils";

import {
  approveDltEntity,
  approveSmsSender,
  approveSmsTemplate,
  listDltEntities,
  listSmsSenders,
  listSmsTemplates,
  openDltDocument,
  rejectDltEntity,
  rejectSmsSender,
  rejectSmsTemplate,
} from "./action";
import {
  RESOURCE_BY_NAME,
  RESOURCE_TABS,
  STATUS_BY_NAME,
  STATUS_CLASSES,
  STATUS_TABS,
} from "./constant";

const companyLabel = (row) => row?.company_name || row?.company_uuid || "—";

const DetailRow = ({ label, children }) => (
  <div className="flex gap-3 text-sm py-1.5">
    <div className="w-40 shrink-0 text-gray-500">{label}</div>
    <div className="text-gray-900 break-words min-w-0">{children}</div>
  </div>
);

const SmsCompliance: FC = () => {
  const queryClient = useQueryClient();
  const tableRef = useRef(null);
  const [resourceTab, setResourceTab] = useState("DLT Entities");
  const [statusTab, setStatusTab] = useState("All");
  const [approveTarget, setApproveTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reviewTarget, setReviewTarget] = useState(null);
  const [docLoadingId, setDocLoadingId] = useState(null);

  const resource = RESOURCE_BY_NAME[resourceTab] || "entities";
  const statusFilter = STATUS_BY_NAME[statusTab] || "all";
  const queryKey = `smsCompliance:${resource}:${statusFilter}`;

  const listFn = useMemo(() => {
    if (resource === "senders") return listSmsSenders;
    if (resource === "templates") return listSmsTemplates;
    return listDltEntities;
  }, [resource]);

  const approveFn = useMemo(() => {
    if (resource === "senders") return approveSmsSender;
    if (resource === "templates") return approveSmsTemplate;
    return approveDltEntity;
  }, [resource]);

  const rejectFn = useMemo(() => {
    if (resource === "senders") return rejectSmsSender;
    if (resource === "templates") return rejectSmsTemplate;
    return rejectDltEntity;
  }, [resource]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: [queryKey] });
    tableRef?.current?.refetchTable?.();
  };

  const { mutate: mutateApprove, isPending: approving } = useMutation({
    mutationFn: (id) => approveFn(id),
    onSuccess: () => {
      showSuccessToast("Approved successfully");
      setApproveTarget(null);
      setReviewTarget(null);
      invalidate();
    },
  });

  const { mutate: mutateReject, isPending: rejecting } = useMutation({
    mutationFn: ({ id, rejection_reason }) => rejectFn({ id, rejection_reason }),
    onSuccess: () => {
      showSuccessToast("Rejected successfully");
      setRejectTarget(null);
      setRejectReason("");
      setReviewTarget(null);
      invalidate();
    },
  });

  const resourceTabArray = RESOURCE_TABS.map((t) => ({
    id: t.id,
    name: t.name,
    cb: (name) => setResourceTab(name),
    error: "",
  }));

  const statusTabArray = STATUS_TABS.map((t) => ({
    id: t.id,
    name: t.name,
    cb: (name) => setStatusTab(name),
    error: "",
  }));

  const handleOpenDocument = async (entityId, documentId, disposition) => {
    try {
      setDocLoadingId(documentId);
      await openDltDocument(entityId, documentId, disposition);
    } catch {
      showErrorToast("Could not open document");
    } finally {
      setDocLoadingId(null);
    }
  };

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

  const columns = useMemo(() => {
    const statusCol = {
      header: "Status",
      accessor: "status",
      cell: (_, props) => (
        <span className={STATUS_CLASSES[props?.status] || ""}>
          {props?.status || "—"}
        </span>
      ),
    };
    const companyCol = {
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
    };
    const createdCol = {
      header: "Submitted",
      accessor: "created_at",
      cell: (value) => (value ? formatDate(value) : "—"),
    };
    const docsCol = {
      header: "Documents",
      accessor: "documents",
      cell: (_, props) => {
        const count = Array.isArray(props?.documents) ? props.documents.length : 0;
        return count ? `${count} file${count === 1 ? "" : "s"}` : "—";
      },
    };
    const actionCol = {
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
    };

    if (resource === "senders") {
      return [
        { header: "Sender ID", accessor: "sender_id" },
        { header: "Header", accessor: "header" },
        { header: "Entity", accessor: "entity" },
        { header: "Operator", accessor: "operator" },
        companyCol,
        statusCol,
        createdCol,
        actionCol,
      ];
    }
    if (resource === "templates") {
      return [
        { header: "Name", accessor: "name" },
        { header: "DLT Template ID", accessor: "dlt_template_id" },
        {
          header: "Message",
          accessor: "message",
          cell: (value) => (
            <span className="line-clamp-2 max-w-xs text-left" title={value}>
              {value || "—"}
            </span>
          ),
        },
        companyCol,
        statusCol,
        createdCol,
        actionCol,
      ];
    }
    return [
      { header: "Entity Name", accessor: "entity_name" },
      { header: "Entity ID", accessor: "entity_id" },
      { header: "Type", accessor: "entity_type" },
      companyCol,
      docsCol,
      statusCol,
      {
        header: "Rejection Reason",
        accessor: "rejection_reason",
        cell: (value) => value || "—",
      },
      createdCol,
      actionCol,
    ];
  }, [resource]);

  const reviewDocs = Array.isArray(reviewTarget?.documents) ? reviewTarget.documents : [];

  return (
    <>
      <section className="w-full bg-white flex max-h-full">
        <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
          <div className="px-3 flex flex-col gap-3">
            <div className="flex flex-wrap gap-3 items-center justify-between">
              <div className="max-w-xl">
                <Tab
                  tabArray={resourceTabArray}
                  tabName={resourceTab}
                  styleType="type1"
                />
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
              <Tab
                tabArray={statusTabArray}
                tabName={statusTab}
                styleType="type1"
              />
            </div>
            <CommonTable
              key={queryKey}
              queryKey={queryKey}
              queryFn={(payload) =>
                listFn({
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
        message="Approve this registration?"
        btnText="Approve"
        variant="success"
      />

      <Dialog
        show={!!rejectTarget}
        title="Reject registration"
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
          Provide a reason. The tenant will see this on their compliance screen.
        </p>
        <textarea
          className="w-full border border-gray-300 rounded-lg p-3 text-sm min-h-[100px]"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Rejection reason"
        />
      </Dialog>

      {/* Hide review while reject/approve overlays are open — all Dialogs share
          z-50, so leaving review up made "Reject with reason" look like a no-op. */}
      <Dialog
        show={!!reviewTarget && !rejectTarget && !approveTarget}
        title="Review registration"
        onClose={() => setReviewTarget(null)}
        hideSubmit={
          !(
            reviewTarget?.status === "pending" ||
            reviewTarget?.status === "rejected"
          )
        }
        onSubmitText="Approve"
        onSubmit={() => {
          setApproveTarget(reviewTarget);
        }}
        onCloseText="Close"
        mainClass="max-w-xl"
      >
        {reviewTarget ? (
          <div className="flex flex-col gap-1">
            {resource === "entities" && (
              <>
                <DetailRow label="Entity name">{reviewTarget.entity_name}</DetailRow>
                <DetailRow label="Entity ID">{reviewTarget.entity_id}</DetailRow>
                <DetailRow label="Type">{reviewTarget.entity_type || "—"}</DetailRow>
              </>
            )}
            {resource === "senders" && (
              <>
                <DetailRow label="Sender ID">{reviewTarget.sender_id}</DetailRow>
                <DetailRow label="Header">{reviewTarget.header || "—"}</DetailRow>
                <DetailRow label="Entity">{reviewTarget.entity || "—"}</DetailRow>
                <DetailRow label="Operator">{reviewTarget.operator || "—"}</DetailRow>
              </>
            )}
            {resource === "templates" && (
              <>
                <DetailRow label="Name">{reviewTarget.name}</DetailRow>
                <DetailRow label="DLT Template ID">
                  {reviewTarget.dlt_template_id || "—"}
                </DetailRow>
                <DetailRow label="Message">
                  <span className="whitespace-pre-wrap">{reviewTarget.message}</span>
                </DetailRow>
              </>
            )}
            <DetailRow label="Company">{companyLabel(reviewTarget)}</DetailRow>
            <DetailRow label="Company UUID">
              <span className="font-mono text-xs">{reviewTarget.company_uuid || "—"}</span>
            </DetailRow>
            <DetailRow label="Status">
              <span className={STATUS_CLASSES[reviewTarget.status] || ""}>
                {reviewTarget.status}
              </span>
            </DetailRow>
            {reviewTarget.rejection_reason ? (
              <DetailRow label="Rejection reason">
                <span className="text-red-600">{reviewTarget.rejection_reason}</span>
              </DetailRow>
            ) : null}
            <DetailRow label="Submitted">
              {reviewTarget.created_at ? formatDate(reviewTarget.created_at) : "—"}
            </DetailRow>

            {resource === "entities" && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                <div className="text-xs font-semibold tracking-wide text-gray-500 mb-2">
                  DOCUMENTS
                </div>
                {reviewDocs.length === 0 ? (
                  <p className="text-sm text-gray-400">No documents uploaded</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {reviewDocs.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex flex-wrap items-center gap-3 text-sm"
                      >
                        <span className="font-medium">{doc.filename}</span>
                        <button
                          type="button"
                          className="text-[#009FC9] hover:underline disabled:opacity-50"
                          disabled={docLoadingId === doc.id}
                          onClick={() =>
                            handleOpenDocument(reviewTarget.id, doc.id, "inline")
                          }
                        >
                          {docLoadingId === doc.id ? "Opening…" : "View"}
                        </button>
                        <button
                          type="button"
                          className="text-[#009FC9] hover:underline disabled:opacity-50"
                          disabled={docLoadingId === doc.id}
                          onClick={() =>
                            handleOpenDocument(reviewTarget.id, doc.id, "attachment")
                          }
                        >
                          Download
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {(reviewTarget.status === "pending" ||
              reviewTarget.status === "approved") && (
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

export default SmsCompliance;
