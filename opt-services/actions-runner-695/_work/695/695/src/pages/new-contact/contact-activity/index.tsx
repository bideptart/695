import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { ContactPrefill } from '@/interfaces/contact-interface';
import CreateContactNew from '../create-new-contact';
import { ArrowLeft, Pencil, UserPlus, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useQuery } from '@tanstack/react-query';
import { getContactList } from '@/services/api';
import { Icon } from '@/assets/icons/icon';
import { useDialpad } from '@/hooks/use-dialpad';
import CustomAvatar from '@/components/custom/custom-avatar';
import ContactCallLogContent from '@/components/custom/contact-call-log-content';

const ContactActivity = () => {
  const { state } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const contactId = searchParams.get('contactId');
  const isLeadList = searchParams.get('isLeadList') === 'true';
  const [showDialer, setShowDialer] = useState(false);
  /* Opening a record is a read. Editing is a decision you take from it, in the
     same window the rest of the product uses for it. */
  const [isEditing, setIsEditing] = useState(false);
  const [numberToAdd, setNumberToAdd] = useState('');
  // Pre-fill for a new contact, sent by the browser extension's "Save to
  // Unified" in the URL fragment (#mcm-prefill=<json>). A fragment never
  // reaches the server, so captured names and emails stay out of access logs.
  const prefillHash = useLocation().hash;
  const prefill = useMemo<ContactPrefill & { phone?: string }>(() => {
    if (searchParams.get('contactId') !== 'add') return {};
    const match = /(?:^#|&)mcm-prefill=([^&]*)/.exec(prefillHash || '');
    if (!match) return {};
    try {
      const raw = JSON.parse(decodeURIComponent(match[1])) as Record<string, unknown>;
      const out: ContactPrefill & { phone?: string } = {};
      const keys = ['first_name', 'last_name', 'email', 'company', 'title', 'notes', 'phone'] as const;
      keys.forEach((key) => {
        const value = typeof raw[key] === 'string' ? String(raw[key]).trim().slice(0, 500) : '';
        if (value) out[key] = value;
      });
      return out;
    } catch (_e) {
      return {};
    }
  }, [prefillHash, searchParams]);

  useEffect(() => {
    if (prefill.phone && !searchParams.get('number')) setNumberToAdd(prefill.phone);
  }, [prefill.phone, searchParams]);

  const { makeCall } = useDialpad();

  const { data: contactData } = useQuery({
    queryKey: ['getContactListById', contactId, isLeadList],
    queryFn: () =>
      getContactList({
        filters: [{ key: 'id', value: contactId }],
        page: 1,
        limit: 1,
        ...(isLeadList ? { isLeadList: true } : {}),
      }),
    select: (data) => data?.data?.data?.result?.rows?.[0] || null,
    enabled: Boolean(contactId && contactId !== 'add'),
  });
  const contactPhone = useMemo(() => {
    const apiPhone = contactData?.contact?.phone || contactData?.phone || '';
    const fallbackPhone = numberToAdd || '';
    return String(apiPhone || fallbackPhone)
      .trim()
      .replace(/\s+/g, '');
  }, [contactData, numberToAdd]);
  const contactDisplayName = useMemo(() => {
    const firstName =
      contactData?.name?.first || contactData?.firstName || contactData?.first_name || '';
    const lastName =
      contactData?.name?.last || contactData?.lastName || contactData?.last_name || '';
    return `${firstName} ${lastName}`.trim();
  }, [contactData]);

  useEffect(() => {
    if (searchParams.get('contactId')) {
      const contactId = searchParams.get('contactId');

      if (contactId === 'add' && searchParams.get('number')) {
        setNumberToAdd(searchParams.get('number') || '');
      }
    } else {
      navigate(isLeadList ? '/campaign/leads' : '/contact');
    }
  }, [isLeadList, navigate, searchParams]);

  useEffect(() => {
    window.addEventListener('OPEN_ACTIVITY_DIALER', openDialer);
    window.addEventListener('CLOSE_ACTIVITY_DIALER', closeDialer);

    return () => {
      window.removeEventListener('OPEN_ACTIVITY_DIALER', openDialer);
      window.removeEventListener('CLOSE_ACTIVITY_DIALER', closeDialer);
    };
  }, []);

  const closeDialer = useCallback(() => {
    setShowDialer(false);
  }, []);
  const openDialer = useCallback(() => {
    setShowDialer(true);
  }, []);
  const isNewContact = contactId === 'add' || !contactId;

  /* One place decides what a contact record says on screen, so the panel can
     stay a plain list and nothing has to guess at an API shape twice. */
  const profileFacts = useMemo(() => {
    const groups = Array.isArray(contactData?.belongsTo)
      ? contactData.belongsTo
          .map((g: any) => g?.groupName || g?.name || g?.label || '')
          .filter(Boolean)
          .join(', ')
      : contactData?.belongsTo?.groupName || contactData?.belongsTo?.name || '';
    const address = [
      contactData?.address?.street,
      contactData?.address?.city,
      contactData?.address?.state,
      contactData?.address?.zipcode,
    ]
      .filter(Boolean)
      .join(', ');
    return [
      { label: 'Phone', value: contactData?.contact?.phone || contactData?.phone || '' },
      { label: 'Email', value: contactData?.contact?.email || contactData?.email || '' },
      { label: 'Company', value: contactData?.profile?.company || contactData?.company || '' },
      { label: 'Job title', value: contactData?.profile?.title || contactData?.title || '' },
      { label: 'Groups', value: groups },
      { label: 'Address', value: address },
      { label: 'Website', value: contactData?.profile?.webpage || contactData?.webpage || '' },
    ];
  }, [contactData]);

  const fallbackHeaderName = contactDisplayName || 'Unknown Contact';
  const fallbackHeaderNumber = contactPhone || '';
  const contactUuid = contactData?._id || contactData?.uuid || '';

  const handleHeaderCallAction = useCallback(() => {
    const normalizedNumber = String(contactPhone || '').trim();
    if (!normalizedNumber) return;

    const extraHeaders = [
      contactDisplayName ? `X-ContactName: ${contactDisplayName}` : '',
      contactUuid ? `X-ContactUuid: ${contactUuid}` : '',
    ].filter(Boolean) as string[];

    makeCall(normalizedNumber, { size: 'mini', extraHeaders });
  }, [contactDisplayName, contactPhone, contactUuid, makeCall]);

  const renderUnifiedHeader = () => (
    <div className="flex items-center w-full px-3 h-16 gap-2 bg-white rounded-none border-b border-gray-200 min-h-[65px]">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="flex items-center justify-center rounded-full w-9 h-9 text-gray-600 hover:bg-gray-100 hover:text-gray-900 shrink-0"
        aria-label="Back"
      >
        <ArrowLeft className="w-5 h-5" />
      </button>
      <div className="relative">
        <CustomAvatar
          name={fallbackHeaderName || fallbackHeaderNumber}
          type="contact"
          image={contactData?.profile?.contactPic}
        />
      </div>
      {/* A name over a number told you nothing you did not already know from the
          row you clicked. What the record actually holds - where they work,
          what they are marked as - belongs at the top of their page. */}
      <div className="flex min-w-0 flex-col">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate text-md font-semibold text-gray-900">{fallbackHeaderName}</p>
          {contactData?.is_vip ? (
            <span className="rounded-md border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-600">
              VIP
            </span>
          ) : null}
          {contactData?.is_blocked ? (
            <span className="rounded-md border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
              Blocked
            </span>
          ) : null}
          {contactData?.is_dnc ? (
            <span className="rounded-md border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[10px] font-semibold text-purple-600">
              DNC
            </span>
          ) : null}
        </div>
        <p className="truncate text-sm text-gray-500">
          {[
            fallbackHeaderNumber,
            contactData?.profile?.company || contactData?.company,
            contactData?.contact?.email || contactData?.email,
          ]
            .filter(Boolean)
            .join('  ·  ') || 'No details saved yet'}
        </p>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          disabled={!fallbackHeaderNumber}
          onClick={handleHeaderCallAction}
          className={`flex items-center justify-center rounded-full w-8 h-8 ${
            fallbackHeaderNumber
              ? 'bg-green-100 text-green-500 hover:bg-green-400 hover:text-white cursor-pointer'
              : 'bg-gray-100 text-gray-400 cursor-not-allowed'
          }`}
          aria-label="Call"
          title={fallbackHeaderNumber ? 'Call' : 'No number available'}
        >
          <Icon name="PhoneIcon" />
        </button>
        <button
          type="button"
          disabled={!fallbackHeaderNumber}
          onClick={() => navigate(`/inbox?formState=contact&number=${fallbackHeaderNumber}`)}
          className={`flex items-center justify-center rounded-full w-8 h-8 ${
            fallbackHeaderNumber
              ? 'bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white cursor-pointer'
              : 'bg-gray-100 text-gray-400 cursor-not-allowed'
          }`}
          aria-label="SMS"
          title={fallbackHeaderNumber ? 'SMS' : 'No number available'}
        >
          <Icon name="Letter" className="w-5 h-5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100vh-64px)] w-full overflow-hidden bg-white flex flex-col">
      <div className="bg-white overflow-hidden">{renderUnifiedHeader()}</div>

      <div className="grid grid-cols-1 md:grid-cols-[26rem_minmax(0,1fr)] flex-1 min-h-0">
        <div className="flex flex-col p-3 gap-2 min-h-0 border-r">
          <p className="px-1 text-xs font-semibold tracking-wide text-gray-600 uppercase">
            Contact Details
          </p>
          <section className="min-h-0 flex-1 overflow-hidden bg-white">
            {showDialer ? (
              <div className="flex h-full min-h-0 w-full items-center justify-center bg-white">
                <div className="flex items-center justify-center p-5" />
              </div>
            ) : isNewContact ? (
              /* Adding somebody who is not saved yet: there is no record to
                 read, so the form is the page. */
              <div className="h-full min-h-0 overflow-auto p-3">
                <CreateContactNew
                  contactData={contactData}
                  isDisable={false}
                  prefillPhone={numberToAdd}
                  prefill={prefill}
                  isLead={isLeadList}
                  hideCancelButton={true}
                  keepFormDataAfterSave={true}
                />
              </div>
            ) : (
              /* The record, read back as facts. It used to be the create form
                 with the person's values typed into it - asterisks, "Saving
                 as", an empty photo slot and all - which is a strange thing to
                 meet when you asked to look at somebody. */
              <div className="h-full min-h-0 overflow-auto p-1">
                <dl className="flex flex-col">
                  {profileFacts.map((fact) => (
                    <div
                      key={fact.label}
                      className="flex flex-col gap-0.5 border-b border-gray-100 px-2 py-2.5 last:border-b-0"
                    >
                      <dt className="text-[11px] font-semibold tracking-wide text-gray-400 uppercase">
                        {fact.label}
                      </dt>
                      <dd
                        className={`text-sm break-words ${
                          fact.value ? 'text-gray-900' : 'text-gray-400'
                        }`}
                      >
                        {fact.value || 'Not set'}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="px-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary bg-white px-3 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary hover:text-white"
                  >
                    <Pencil className="h-4 w-4" />
                    Edit contact
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>

        {isEditing ? (
          <Dialog open={isEditing} onOpenChange={(open) => !open && setIsEditing(false)}>
            <DialogContent
              showCloseButton={false}
              overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
              className="flex max-h-[min(88vh,860px)] w-[min(680px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
            >
              <div className="flex items-start gap-3 border-b border-gray-100 px-6 pt-5 pb-4">
                <span
                  aria-hidden="true"
                  className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary"
                >
                  <UserPlus className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="text-[17px] leading-tight font-semibold text-gray-900">
                    Edit {fallbackHeaderName}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-[13px] text-gray-500">
                    Change what your company has on file for them.
                  </DialogDescription>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  aria-label="Close"
                  className="-mt-1 -mr-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
                >
                  <X className="h-[18px] w-[18px]" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col px-6 pt-3 pb-5">
                <CreateContactNew
                  contactData={contactData}
                  isDisable={false}
                  isLead={isLeadList}
                  keepFormDataAfterSave
                  handleClose={() => setIsEditing(false)}
                />
              </div>
            </DialogContent>
          </Dialog>
        ) : null}

        <div className="flex flex-col gap-2 min-h-0">
          <section className="bg-white overflow-hidden flex-1 min-h-0">
            <ContactCallLogContent
              phoneNumber={contactPhone}
              hideInnerHeader={true}
              className="h-full min-h-0"
              state={state}
            />
          </section>
        </div>
      </div>
    </div>
  );
};

export default ContactActivity;
