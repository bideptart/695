import CustomSelect from '@/components/custom/custom-select';
import Loader from '@/components/custom/loader';
import { useUser } from '@/hooks/use-user';
import { cn, formatFileSize, getEnv, handleAlert } from '@/lib/utils';
import { getFaxLicence, getFaxUsage, mediaUploadUrl, sendFax } from '@/services/api';
import { readPdfPageCount } from '@/lib/pdf-page-count';
import { readFaxLicence } from '@/lib/fax-licence';
import {
  composerAllowance,
  faxSentAllowanceText,
  readFaxUsage,
  sendAllowanceOf,
  usageAfterSend,
  type FaxUsage,
} from '@/lib/fax-billing';
import {
  FAX_ALREADY_SENT_TEXT,
  FAX_NO_ANSWER_TEXT,
  FAX_SENT_TEXT,
  faxDocumentIdentity,
  keyForFaxDraft,
  wasFaxAlreadySent,
  type FaxKeyHolder,
} from '@/lib/fax-idempotency';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import * as yup from 'yup';
import RecipientField from '../recipient-field';

const MAX_FAX_FILE_SIZE = 10 * 1024 * 1024;

const validationSchema = yup.object().shape({
  from: yup
    .object({
      label: yup.string().required(),
      value: yup.string().required(),
    })
    .nullable()
    .required('DID number is required'),
  to: yup.string().required('Phone number is required'),
});

const isPdfFile = (file: File) => {
  const mimeType = String(file.type || '').toLowerCase();
  const hasPdfExtension = String(file.name || '')
    .toLowerCase()
    .endsWith('.pdf');
  return hasPdfExtension && (!mimeType || mimeType === 'application/pdf');
};

const normalizePhoneNumber = (number: string) => {
  const normalizedNumber = String(number || '')
    .trim()
    .replace(/\s+/g, '');
  return normalizedNumber.startsWith('+') ? normalizedNumber : `+${normalizedNumber}`;
};

interface SendFaxModalProps {
  handleClose?: (sent?: boolean) => void;
  defaultNumber?: string;
  faxDIDOptions?: any[];
  selectedDID?: any;
  isFromDisabled?: boolean;
}

const SendFaxModal = ({
  handleClose = () => undefined,
  defaultNumber = '',
  faxDIDOptions = [],
  selectedDID,
  isFromDisabled = false,
}: SendFaxModalProps) => {
  const { user } = useUser();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [faxFile, setFaxFile] = useState<File | null>(null);
  /* Null means "could not be read", which is a different answer from a number
     and is shown as such rather than being rounded down to one page. */
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [fileError, setFileError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const queryClient = useQueryClient();
  /* The key this fax is sent with (lib/fax-idempotency.ts). It lives as long
     as the composer does, so a second press or a retry after a dropped
     connection carries the same one and the server sends the fax once. It is
     worked out at the moment of sending rather than on every keystroke: the
     same from, to and document give the same key back, anything else a new
     one, which is the same rule seen from the only place it matters. */
  const keyHolderRef = useRef<FaxKeyHolder | null>(null);
  /* True from the press of Send until that attempt is over. A ref because the
     state flags below are only as fresh as the last render: two clicks in the
     same moment both saw "not sending" and both went out. */
  const sendingRef = useRef(false);
  /* What the last send was asked to send, for reading its answer against. */
  const variablesRef = useRef<{ from: string } | null>(null);

  const {
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitted },
  } = useForm<any>({
    mode: 'onChange',
    defaultValues: {
      from: selectedDID?.value ? selectedDID : faxDIDOptions[0] || null,
      to: defaultNumber,
    },
    resolver: yupResolver(validationSchema),
  });

  const [from, to] = watch(['from', 'to']);

  /* What the chosen line has left of this month's included pages, and the
     most pages one fax may carry. Both are the server's figures
     (`POST /api/fax/usage`, `POST /api/fax/licence`); when either cannot be
     had the composer says nothing about it and the server still decides.
     The sentences are worked out in lib/fax-billing.ts, where they are tested. */
  const { data: faxUsage } = useQuery({
    queryKey: ['faxUsage'],
    queryFn: async () => readFaxUsage(await getFaxUsage({})),
    retry: false,
    staleTime: 30_000,
  });
  const { data: faxLicence } = useQuery({
    queryKey: ['faxLicence'],
    queryFn: () => getFaxLicence({}),
    select: readFaxLicence,
    retry: false,
    staleTime: 60_000,
  });
  const allowance = composerAllowance({
    usage: faxUsage,
    didNumber: from?.value,
    pages: faxFile ? pageCount : null,
    maxPagesPerFax: faxLicence?.maxPagesPerFax,
  });

  useEffect(() => {
    if (from?.value) return;
    const defaultFrom = selectedDID?.value ? selectedDID : faxDIDOptions[0];
    /* No validation on this hydration: it runs the whole schema and would
       report the empty To field before anyone has touched the form. */
    if (defaultFrom) setValue('from', defaultFrom);
  }, [faxDIDOptions, from?.value, selectedDID, setValue]);

  const { mutateAsync: sendFaxMutate, isPending } = useMutation({
    mutationFn: sendFax,
    onSuccess: (response: any) => {
      /* This fax is done with. Whatever is sent next is a different fax, even
         the same document to the same number, and gets a key of its own. */
      keyHolderRef.current = null;
      queryClient.invalidateQueries({ queryKey: ['faxList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['faxToNumberList'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['getUsersDetails'], exact: false });
      /* What the send did to the allowance is in its answer, and that is the
         truth: the sentence shown before sending was a forecast from the last
         usage answer. The line's figures are put right from it at once, and
         asked for again. */
      const sent = wasFaxAlreadySent(response) ? null : sendAllowanceOf(response);
      if (sent) {
        const line = String(variablesRef.current?.from || '');
        queryClient.setQueryData<FaxUsage | null>(['faxUsage'], (held) => usageAfterSend(held, line, sent));
      }
      queryClient.invalidateQueries({ queryKey: ['faxUsage'] });
      /* `duplicate` means the server already had this key: the earlier request
         did arrive, the fax went once, and nothing was charged for this one.
         That is the outcome the person wanted, so the composer closes - but it
         does not claim to have sent a fax just now. */
      handleAlert({
        type: 'success',
        text: wasFaxAlreadySent(response)
          ? FAX_ALREADY_SENT_TEXT
          : faxSentAllowanceText(sent) ?? FAX_SENT_TEXT,
      });
      handleClose(true);
    },
    onError: ({ response }: any) => {
      /* No answer at all is reported by handleSendFax, which knows whether the
         request had left. Everything else is the server's own sentence - a 409
         says "This fax is already being sent." - and the composer stays open
         with the same key, so pressing Send later finds the fax it started. */
      if (!response) return;
      /* Also the two refusals about pages: over the most one fax may carry,
         and "this line's included pages could not be checked" - which says
         nothing was charged and to try again, with the same key. */
      handleAlert({
        type: 'error',
        text: response?.data?.error?.message || response?.data?.message || 'Failed to send fax',
      });
    },
  });

  const clearFile = () => {
    setFaxFile(null);
    setPageCount(null);
    setFileError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const selectFile = (file?: File | null) => {
    if (!file) return;

    if (!isPdfFile(file)) {
      clearFile();
      setFileError('Only PDF files are allowed');
      handleAlert({ type: 'error', text: 'Only PDF files are allowed' });
      return;
    }

    if (file.size > MAX_FAX_FILE_SIZE) {
      clearFile();
      setFileError('PDF file size must be 10MB or less');
      handleAlert({ type: 'error', text: 'PDF file size must be 10MB or less' });
      return;
    }

    setFileError('');
    setFaxFile(file);
    /* Counted here rather than at send time so the number is on screen next to
       the file, where somebody can see it is wrong before paying for it. */
    readPdfPageCount(file).then(setPageCount);
  };

  const uploadFaxFile = async (file: File) => {
    const companyUuid = user?.company_info?.uuid || user?.company_uuid;
    if (!companyUuid) throw new Error('Company uuid not found');

    const uploadResponse = await mediaUploadUrl({
      uuid: companyUuid,
      type: 'fax',
      file_name: file.name,
    });
    const uploadResult = uploadResponse?.data?.data?.result;
    const uploadUrl = uploadResult?.url;
    const fileName = uploadResult?.file_name;

    if (!uploadUrl || !fileName) throw new Error('Failed to generate fax upload URL');

    const fileUploadResponse = await fetch(uploadUrl, {
      method: 'PUT',
      body: file,
    });

    if (!fileUploadResponse.ok) throw new Error('Failed to upload PDF');
    const apiBaseUrl = String(getEnv().VITE_API_BASE_URL || '').replace(/\/+$/, '');
    if (!apiBaseUrl) throw new Error('API base URL is not configured');

    return `${apiBaseUrl}/api/media/direct/${encodeURIComponent(companyUuid)}/fax/${encodeURIComponent(fileName)}`;
  };

  const handleSendFax = async (values: any) => {
    if (sendingRef.current || isPending || isUploading) return;
    if (!faxFile) {
      setFileError('PDF file is required');
      return;
    }

    /* A document over the most one fax may carry is refused here, with the
       limit, before anything is uploaded. The server refuses it too. */
    if (allowance.refusal) {
      handleAlert({ type: 'error', text: allowance.refusal });
      return;
    }

    const fromNumber = normalizePhoneNumber(values?.from?.value);
    const toNumber = normalizePhoneNumber(values?.to);
    variablesRef.current = { from: fromNumber };
    keyHolderRef.current = keyForFaxDraft(keyHolderRef.current, {
      from: fromNumber,
      to: toNumber,
      document: faxDocumentIdentity(faxFile),
    });
    const idempotencyKey = keyHolderRef.current.key;

    sendingRef.current = true;
    setIsUploading(true);
    let sendRequested = false;
    try {
      const mediaUrl = await uploadFaxFile(faxFile);
      sendRequested = true;
      await sendFaxMutate({
        from: fromNumber,
        to: toNumber,
        mediaUrl,
        /* The real count. This was hard-coded to 1, and the server bills
           `fax_rate * pageCount`, so every multi-page fax was charged as a
           single page and the thread said "1 page" for all of them. A file we
           cannot count still has to send something the server accepts (a
           positive integer), and the composer says so above the button. */
        pageCount: pageCount && pageCount > 0 ? pageCount : 1,
        storePreview: true,
        previewFormat: 'pdf',
        idempotency_key: idempotencyKey,
      });
    } catch (error: any) {
      if (!error?.response) {
        handleAlert({
          type: 'error',
          /* Once the send request has left, silence does not mean it failed:
             the fax may be on its way. The key makes trying again safe, so
             that is what the message says to do. */
          text: sendRequested ? FAX_NO_ANSWER_TEXT : error?.message || 'Failed to upload PDF',
        });
      }
    } finally {
      sendingRef.current = false;
      setIsUploading(false);
    }
  };

  const isSubmitting = isPending || isUploading;
  const canSend = Boolean(from?.value && String(to || '').trim() && faxFile) && !allowance.refusal;

  return (
    <form
      className="mcm-col mcm-col-stage flex h-full w-full min-h-0 flex-col"
      onSubmit={handleSubmit(handleSendFax)}
    >
      {/* Same header a thread has — closing is the X. */}
      <div className="mcm-thread-head">
        <div className="min-w-0 flex-1">
          <div className="mcm-thread-name">New fax</div>
          <div className="mcm-thread-num">
            <span className="mcm-tag neu">FAX</span>
          </div>
        </div>
        <button
          type="button"
          className="mcm-iconbtn"
          onClick={() => handleClose()}
          aria-label="Close new fax"
          title="Close"
        >
          <X className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* addressing — lines, not boxes */}
      <div className="mcm-addr">
        <span className="mcm-addr-label">From:</span>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {/* No flag of its own: each option carries one (inbox/index.tsx
              builds them), so a second here showed the flag twice. */}
          <CustomSelect
            className="mcm-addr-select"
            options={faxDIDOptions}
            value={from}
            placeholder="Select a fax number"
            handleChange={(value) => setValue('from', value, { shouldValidate: true })}
            isDisabled={isFromDisabled}
          />
        </span>
      </div>
      <div className="mcm-addr">
        <span className="mcm-addr-label">To:</span>
        <RecipientField
          value={String(to || '')}
          fromNumber={from?.value}
          onChange={(next) => setValue('to', next, { shouldValidate: true })}
          error={isSubmitted ? (errors?.to?.message as string) : ''}
          autoFocus={!isFromDisabled}
        />
      </div>

      <div className="mcm-compose-body">
        {faxFile ? (
          /* Still a label, so clicking the card swaps the PDF for another one
             without having to remove it first. */
          <label
            htmlFor="fax-file-upload"
            className="mcm-doc cursor-pointer"
            title="Choose a different PDF"
          >
            <span className="mcm-doc-ic">
              <FileText className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="mcm-doc-name block">{faxFile.name}</span>
              <span className="mcm-doc-sub block">
                {formatFileSize(faxFile.size)} · PDF ·{' '}
                {pageCount === null
                  ? 'page count unavailable'
                  : `${pageCount} page${pageCount === 1 ? '' : 's'}`}
              </span>
            </span>
            <button
              type="button"
              className="mcm-iconbtn"
              onClick={(event) => {
                // inside a label: without this, removing also reopens the picker
                event.preventDefault();
                event.stopPropagation();
                clearFile();
              }}
              aria-label="Remove PDF"
              title="Remove PDF"
            >
              <X className="h-4 w-4" />
            </button>
          </label>
        ) : (
          <label
            htmlFor="fax-file-upload"
            className={cn('mcm-drop', isDragging && 'is-dragging', fileError && 'is-error')}
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsDragging(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsDragging(false);
              selectFile(event.dataTransfer.files?.[0]);
            }}
          >
            <Upload className="h-5 w-5" />
            <span className="mcm-drop-title">{isDragging ? 'Drop PDF here' : 'Upload a PDF'}</span>
            <span className="mcm-drop-sub">Drag one in, or click to choose · max 10MB</span>
          </label>
        )}

        <input
          ref={fileInputRef}
          id="fax-file-upload"
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onClick={(event) => {
            event.currentTarget.value = '';
          }}
          onChange={(event) => selectFile(event.target.files?.[0])}
        />

        {fileError ? (
          <p className="mcm-compose-hint" style={{ color: 'var(--mcm-crit)' }}>
            {fileError}
          </p>
        ) : null}
      </div>

      <div className="mcm-composer">
        {/* The allowance, before the fax is sent: what this line has left this
            month, and whether this document is inside it. */}
        {allowance.lineText || allowance.faxText || allowance.refusal ? (
          <div className="mcm-fax-allowance" data-testid="fax-allowance">
            {allowance.lineText ? <span data-testid="fax-allowance-line">{allowance.lineText}</span> : null}
            {allowance.faxText ? (
              <span className="is-fax" data-testid="fax-allowance-fax">
                {allowance.faxText}
              </span>
            ) : null}
            {allowance.refusal ? (
              <span className="is-refused" role="alert" data-testid="fax-page-limit">
                {allowance.refusal}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="mcm-composer-foot" style={{ marginTop: 0 }}>
          <span>
            {faxFile && pageCount === null
              ? 'A fax is one PDF. This one\u2019s page count could not be read, so it will be sent as a single page - check your bill if it is longer.'
              : /* What a fax costs is said above, from the line's own
                   figures, when they are known; "charged per page" on its own
                   is not true of a fax inside the allowance. */
                allowance.lineText
                ? 'A fax is one PDF. Attach it above, then send.'
                : 'A fax is one PDF. Attach it above, then send. Faxes are charged per page.'}
          </span>
          <span className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className="mcm-btn sm"
              onClick={() => handleClose()}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="mcm-btn sm primary"
              disabled={!canSend || isSubmitting}
            >
              {isSubmitting ? <Loader variant="white" size="sm" /> : 'Send Fax'}
            </button>
          </span>
        </div>
      </div>
    </form>
  );
};

export default SendFaxModal;
