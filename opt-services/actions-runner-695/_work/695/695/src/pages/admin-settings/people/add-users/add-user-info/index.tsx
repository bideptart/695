import { useFieldArray, useFormContext } from 'react-hook-form';
import CustomSelect from '@/components/custom/custom-select';
import { Input } from '@/components/ui/input';
import { useUser } from '@/hooks/use-user';
import { useEffect, useMemo, useRef, useState } from 'react';
import { userInitialState } from '../../../constants';
import { useQuery } from '@tanstack/react-query';
import { getRoleList, getUserList, listDeletedMembers, validateUser } from '@/services/api';
import PhoneInput from 'react-phone-input-2';
import 'react-phone-input-2/lib/style.css';
import type { ISELECTVALUE } from '@/interfaces/api-interfaces';
import OrderSummary from '../order-summary';
import { Label } from '@/components/ui/label';
import ErrorTooltip from '@/components/custom/error-tooltip';
import { generateRandomExtension, handleAlert } from '@/lib/utils';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { AlertTriangle, Info, Minus, Plus, RefreshCw, X } from 'lucide-react';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import { NEW_PERSON_ROLE_KEY, readNewPersonRole } from '@/lib/role-permission-defaults';
import { ROLE_TEMPLATES_KEY, describeStarter, readRoleTemplates, type StarterTemplate } from '@/lib/role-templates';
import { templateList } from '@/services/api';
import { decideInviteRole, describeRole, roleChoices, roleWarning, toRoleChoice } from '@/lib/invite-role';
import { PEOPLE_CSV_TEMPLATE, readPeopleCsv, type ImportResult } from '@/lib/people-csv';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import { storedRoleSelection, displayedRoleSelection } from '@/lib/role-selection';
import {
  blocksInvite,
  clashForField,
  explainTakenEmail,
  findInviteClashes,
  summariseClashes,
} from '@/lib/invite-duplicates';
import { fetchAllPages, PEOPLE_MAX_PAGES } from '@/lib/fetch-all-pages';
import { EMAIL_MAX, NAME_MAX } from '../schema';
import { useInviteSites } from '../invite-sites';
import {
  MAX_PEOPLE_PER_INVITE,
  inviteBlockedReason,
  maxPeopleInInvite,
  overLimitReason,
  purchasableSeats as seatsForSale,
} from '../invite-limits';

type User = typeof userInitialState;
type ValidationErrorMap = {
  [index: number]: {
    email?: string;
    phone?: string;
    extension?: string;
  };
};
/* Exported for the parent form, which holds the server's answers so they
   survive going to step 2 and Back. */
export type { ValidationErrorMap };

const AddUserInfo = ({
  setIspaymentRequired,
  setOrderSummary,
  setIsUserValidatorError,
  dataGetMyPlanDetails,
  setPaymentCalculation,
  licensed = false,
  validationErrors,
  setValidationErrors,
}: any) => {
  const {
    register,
    watch,
    setValue,
    control,
    formState: { errors, submitCount },
  }: any = useFormContext<any>();
  const { user } = useUser();

  /* Which person is on screen. Ten of them stacked was a long scroll in a
     drawer, and the fields of person nine looked exactly like the fields of
     person two; a page each means the form is always the same height and the
     card header says whose it is. */
  const [page, setPage] = useState(0);

  const formFieldArrayInstance = useFieldArray({
    control: control,
    name: 'users',
  });

  const { data: companySiteList, isLoading } = useInviteSites();

  const { data: roleList = [], isPending } = useQuery({
    queryKey: ['useRolesList', false],
    queryFn: () => getRoleList(),
    select: (data) => data?.data?.data?.result?.rows || [],
  });

  /* The role a new person should start on, if the company has chosen one under
     Admin > People > Default permissions. Without it this box opens empty and
     whoever is adding somebody has to remember which of the roles is right. */
  const { data: companyDefaults } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });
  const defaultRoleId = readNewPersonRole(
    (companyDefaults as any)?.settings?.[NEW_PERSON_ROLE_KEY],
  );
  /* Which settings template a role brings with it (Default permissions page),
     so the row can say so before the person is created. */
  const roleTemplates = readRoleTemplates((companyDefaults as any)?.settings?.[ROLE_TEMPLATES_KEY]);
  const { data: starterTemplates = [] } = useQuery({
    queryKey: ['templateListQuery'],
    queryFn: () => templateList({ page: 1, limit: 1000, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as StarterTemplate[],
    enabled: Object.keys(roleTemplates).length > 0,
  });

  /* Everybody already on the account, read under the key the People page
     already uses so opening this form from there costs nothing extra.
     It is what lets a clash say "Amara Osei, at London" instead of the
     platform's four words, "Email already exists!". */
  const { data: roster = [] } = useQuery({
    queryKey: ['directoryPeople'],
    queryFn: () => fetchAllPages(getUserList, {}, { maxPages: PEOPLE_MAX_PAGES }),
    select: (rows: any) => rows || [],
  });

  /* Which role a new person starts on, and why that one. The company's own
     answer wins; with no answer the narrowest role on the account is used, and
     an administrator is never chosen for somebody automatically. The reasoning
     and its tests live in lib/invite-role.ts, so this form and the Default
     permissions screen cannot drift apart. */
  const roleDecision = useMemo(
    () => decideInviteRole({ savedRoleId: defaultRoleId, roles: roleList }),
    [defaultRoleId, roleList],
  );

  /* Which rows have already been offered that answer, held by the row's own id
     rather than its position — removing the first row renumbers every other
     one, and a set of positions would then re-fill a row somebody had
     deliberately cleared. A row is filled in once and never again. */
  const seededRows = useRef<Set<string>>(new Set());

  const { fields, append, remove, replace } = formFieldArrayInstance;

  const [users] = watch(['users']) as [User[]];

  useEffect(() => {
    const picked = roleDecision.role;
    if (!picked || !Array.isArray(users)) return;

    fields.forEach((field: any, index: number) => {
      const rowId = String(field?.id || index);
      if (seededRows.current.has(rowId)) return;
      seededRows.current.add(rowId);
      // Never overwrite a row somebody has already answered.
      if ((users as any[])[index]?.role?.value) return;

      setValue(`users.${index}.role`, { label: picked.name, value: picked.id });
      setValue(`users.${index}.role_uuid`, picked.custom ? '' : picked.id);
      setValue(`users.${index}.custom_role_uuid`, picked.custom ? picked.id : '');
    });
  }, [roleDecision, fields, users, setValue]);

  /* The role showing on one row right now, whether it was filled in for the
     admin or picked by hand. Used to say underneath what that role actually
     allows, because the names alone do not. */
  const chosenRoleOf = (index: number) => {
    const value = (users as any[])?.[index]?.role?.value;
    if (!value) return null;
    return toRoleChoice(
      roleList.find(
        (item: any) => (item?.type === 'custom' ? item?.uuid : item?.role_uuid) === value,
      ),
    );
  };

  /* People removed in the last 72 hours keep their address until the window
     ends; the server then refuses a new person with it. Same key and call as
     the Removed tab, so this costs nothing extra there. */
  const { data: removedPeople = [] } = useQuery({
    /* Every removed person in the company: a duplicate is a duplicate whoever covers them. */
    queryKey: ['directoryRemovedPeople', 'all'],
    queryFn: () => listDeletedMembers(),
    select: (res: any) => {
      const rows = res?.data?.data?.result?.rows;
      return Array.isArray(rows) ? rows : [];
    },
    retry: false,
    staleTime: 60 * 1000,
  });

  /* The same person typed twice, or somebody who is already here. The platform
     cannot find either — two unsaved rows are not "taken" yet, and its check
     spans every company it hosts rather than just this one. */
  /* Keyed on the typed values: react-hook-form changes `users` in place, so
     the array itself never looked different and the check never re-ran. */
  const clashKey = JSON.stringify(
    ((users as any[]) || []).map((u) => [u?.email, u?.extension, u?.phone]),
  );
  const clashes = useMemo(
    () => findInviteClashes({ rows: users, roster, removed: removedPeople }),
    [clashKey, roster, removedPeople],
  );
  const { user_info = {} } = user || {};
  /* The phone box starts on the chosen location's country, not always the US. */
  const siteCountry = String(
    (companySiteList || []).find((site: any) => site?.uuid === watch('site')?.value)?.country || '',
  ).trim();
  const phoneCountry = /^[A-Za-z]{2}$/.test(siteCountry) ? siteCountry.toLowerCase() : 'us';
  const blockedReason = inviteBlockedReason(user, dataGetMyPlanDetails);

  const planCost = dataGetMyPlanDetails?.current_plan_details?.discount_enabled
    ? dataGetMyPlanDetails?.current_plan_details?.discount_price || 0
    : dataGetMyPlanDetails?.current_plan_details?.original_price || 0;

  const licenseInfo = useMemo(() => {
    const licenseDetail = dataGetMyPlanDetails?.license_detail || {};

    /* What this screen used to show on its own: spare licences + licences freed
       by revoked users. */
    const reportedFree =
      (licenseDetail?.free_licenses || 0) + (licenseDetail?.free_revoked_licenses || 0);

    /* What the API actually enforces when it decides whether to charge:
       licences owned minus licences already in use. If either field is missing
       we fall back to the old number rather than guess. */
    const totalLicenses = Number(licenseDetail?.total_licenses);
    const usedLicenses = Number(licenseDetail?.used_licenses);
    const enforcedFree =
      Number.isFinite(totalLicenses) && Number.isFinite(usedLicenses)
        ? Math.max(0, totalLicenses - usedLicenses)
        : null;

    /* Trust the smaller of the two. Promising a free seat the API then refuses
       to create is what dead-ends the admin, so we would rather show the
       payment step they can actually complete. */
    const available = enforcedFree === null ? reportedFree : Math.min(reportedFree, enforcedFree);
    const hasLicenseMismatch = enforcedFree !== null && enforcedFree !== reportedFree;

    const currentUserCount = users?.length || 0;
    const extraUnits = Math.max(0, currentUserCount - available);

    const extraCharge = extraUnits > 0;
    const cost = extraUnits * planCost;

    return {
      available,
      reportedFree,
      enforcedFree,
      hasLicenseMismatch,
      currentUserCount,
      extraUnits,
      extraCharge,
      cost,
    };
  }, [users, dataGetMyPlanDetails, planCost]);
  const setFieldError = (index: number, type: string, message?: string) =>
    setValidationErrors((prev: ValidationErrorMap) => ({
      ...prev,
      [index]: { ...prev?.[index], [type]: message },
    }));

  /* Rows are numbered by position, so the server's answers move with them. */
  const dropRowErrors = (removedIndexes: number[]) => {
    const gone = new Set(removedIndexes);
    setValidationErrors((prev: ValidationErrorMap) => {
      const next: ValidationErrorMap = {};
      Object.keys(prev || {})
        .map(Number)
        .forEach((from) => {
          if (gone.has(from)) return;
          next[from - [...gone].filter((g) => g < from).length] = prev[from];
        });
      return next;
    });
  };

  /* Whether the platform has rejected anything still on the form.
     It used to be set straight from each reply, which meant a successful check
     on row two's phone cleared the flag row one's rejected email had raised —
     and the Continue button came back on with a known-bad row on screen. Read
     from the errors themselves and that cannot happen: the flag is true exactly
     while a rejection is showing. */
  const apiRejected = useMemo(
    () =>
      Object.values(validationErrors || {}).some(
        (row: any) => row && Object.values(row).some((message) => Boolean(message)),
      ),
    [validationErrors],
  );


  /* What to show under a field, worst first: a clash we can explain properly
     beats the platform's wording, and the platform's wording beats nothing.
     "Email already exists!" is turned into a sentence naming the colleague, or
     saying plainly that the address belongs outside this company — which the
     platform's own answer never distinguishes. */
  const emailProblem = (index: number) => {
    const clash = clashForField(clashes, index, 'email');
    if (clash) return clash.message;
    const fromApi = validationErrors?.[index]?.email;
    if (fromApi) {
      return /already exists/i.test(String(fromApi))
        ? explainTakenEmail((users as any[])?.[index]?.email, roster, removedPeople) || fromApi
        : fromApi;
    }
    return errors?.users?.[index]?.email?.message;
  };

  const extensionProblem = (index: number) =>
    clashForField(clashes, index, 'extension')?.message ||
    errors?.users?.[index]?.extension?.message ||
    validationErrors?.[index]?.extension;

  const phoneProblem = (index: number) =>
    clashForField(clashes, index, 'phone')?.message ||
    errors?.users?.[index]?.phone?.message ||
    validationErrors?.[index]?.phone;

  /* Whether anything on this one person is wrong. Ten collapsed-looking cards
     and one bad field in the middle is the case this is for: the card says so
     on its own header, so the problem is findable without opening each one. */
  const rowProblem = (index: number) =>
    Boolean(
      emailProblem(index) ||
        phoneProblem(index) ||
        extensionProblem(index) ||
        errors?.users?.[index]?.first_name?.message ||
        errors?.users?.[index]?.last_name?.message ||
        errors?.users?.[index]?.role?.value?.message,
    );

  /* One timer per row and field. A single shared timer let the check of one
     field cancel the check of another, so only the last one typed was asked.
     An answer for a value that has since changed is ignored. */
  const validateTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const latestChecked = useRef<Record<string, string>>({});
  useEffect(
    () => () => Object.values(validateTimers.current).forEach((timer) => clearTimeout(timer)),
    [],
  );
  const handleValidateUser = (
    { value, type }: { value: any; type: 'email' | 'phone' | 'extension' },
    index: number,
  ) => {
    const key = `${index}:${type}`;
    const sent = String(value ?? '');
    latestChecked.current[key] = sent;
    clearTimeout(validateTimers.current[key]);
    if (!sent.trim()) {
      setFieldError(index, type, undefined);
      return;
    }
    validateTimers.current[key] = setTimeout(async () => {
      try {
        await validateUser({ value, type });
        if (latestChecked.current[key] === sent) setFieldError(index, type, undefined);
      } catch (err: any) {
        if (latestChecked.current[key] === sent) setFieldError(index, type, err?.response?.data?.message);
      }
    }, 500);
  };

  const MAX_USERS = MAX_PEOPLE_PER_INVITE;

  /* How many more seats the plan itself will sell, as opposed to how many are
     already paid for and idle. "Unlimited" is a real answer here. */
  const purchasableSeats = seatsForSale(user, dataGetMyPlanDetails);
  /* Free seats count too: a capped plan with idle seats can still fill them. */
  const maxPeople = maxPeopleInInvite(licenseInfo.available, purchasableSeats);
  const limitReason = blockedReason || overLimitReason(users?.length || 0, maxPeople);

  /* Continue is off while anything on this form would be refused — by the
     platform, by the duplicate checks it cannot make, or by the plan. */
  useEffect(() => {
    setIsUserValidatorError(apiRejected || blocksInvite(clashes) || Boolean(limitReason));
  }, [apiRejected, clashes, limitReason, setIsUserValidatorError]);

  /* The person as they are being typed, for the card header. Falls back to the
     position so a card is never nameless. */
  const rowName = (index: number) => {
    const row: any = (users as any[])?.[index] || {};
    const full = [row?.first_name, row?.last_name].filter(Boolean).join(' ').trim();
    return full || `Person ${index + 1}`;
  };

  /* CSV import fills the same cards a person would type into, so seats,
     payment and the server's checks all still apply. Nothing is saved here. */
  const csvInput = useRef<HTMLInputElement>(null);
  const [importReport, setImportReport] = useState<ImportResult | null>(null);

  const downloadCsvTemplate = () => {
    const url = URL.createObjectURL(new Blob([PEOPLE_CSV_TEMPLATE], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'people-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const importCsvFile = async (file: File | undefined) => {
    if (!file) return;
    /* The same rules as the + button: an import used to skip them. */
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return;
    }
    const current = (users as any[]) || [];
    const isBlank = (u: any) => !u?.first_name && !u?.last_name && !u?.email && !u?.phone;
    const kept = current.filter((u) => !isBlank(u));
    const taken = new Set(kept.map((u) => String(u?.email || '').trim().toLowerCase()).filter(Boolean));
    let report: ImportResult;
    try {
      report = readPeopleCsv(await file.text(), roleChoices(roleList as any[]), taken);
    } catch {
      handleAlert({ text: 'That file could not be read.', type: 'error' });
      return;
    }
    const room = Math.max(0, maxPeople - kept.length);
    const added = report.people.slice(0, room);
    if (report.people.length > room) {
      report.warnings.push({
        line: 0,
        message:
          maxPeople < MAX_USERS
            ? `Your plan lets you add ${maxPeople} ${maxPeople === 1 ? 'person' : 'people'}. ${report.people.length - room} more were not added.`
            : `The form holds ${MAX_USERS} people. ${report.people.length - room} more were not added.`,
      });
    }
    setImportReport(report);
    if (added.length === 0) return;
    const cards = added.map((person) => ({
      ...userInitialState,
      first_name: person.first_name,
      last_name: person.last_name,
      email: person.email,
      phone: person.phone,
      ...(person.role
        ? {
            role: { label: person.role.name, value: person.role.id },
            role_uuid: person.role.custom ? '' : person.role.id,
            custom_role_uuid: person.role.custom ? person.role.id : '',
          }
        : {}),
    }));
    replace([...kept, ...cards] as any);
    setPage(kept.length);
  };

  const addRows = (count: number) => {
    Array.from({ length: count }).forEach(() => {
      append({ ...userInitialState });
    });
    /* Stay where you are. The plus adds a page at the end and the chip for it
       appears in the strip, but it does not move you: being thrown onto an
       empty form loses your place in the one you were part-way through
       filling in. You go to the new person by clicking their chip. */
  };

  /* The last person off the end. Never the only one — a form with nobody on it
     has nothing to submit, so the minus is disabled at one rather than leaving
     an empty list behind. */
  const removeLastRow = () => {
    if (fields.length <= 1) return;
    dropRowErrors([fields.length - 1]);
    remove(fields.length - 1);
  };

  /* The count as a number you can type or step with the keyboard. It was
     plain text between the two buttons, so from the keyboard the only way to
     change it was to Tab onto a button and press Enter - nothing happened on
     the number itself. Adding goes through handleAddUser, so the plan and
     10-person limits and their messages are exactly the same; removing takes
     people off the end, like the minus button. */
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const setPeopleCount = (target: number) => {
    if (!Number.isFinite(target)) return;
    const next = Math.round(target);
    if (next === fields.length) return;
    if (next > fields.length) {
      handleAddUser(next - fields.length);
      return;
    }
    const keep = Math.max(1, next);
    const drop = Array.from({ length: fields.length - keep }, (_, i) => keep + i);
    if (drop.length) {
      dropRowErrors(drop);
      remove(drop);
    }
  };

  /* Remove whoever is on screen, then stay in range. */
  const removeRow = (index: number) => {
    if (fields.length <= 1) return;
    dropRowErrors([index]);
    remove(index);
  };

  /* Every route that adds people comes through here, so none of them can
     disagree about what the plan allows. `requested` is how many rows the
     admin is asking for. */
  const handleAddUser = (requested: number) => {
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return;
    }

    if (requested < 1 || requested > MAX_USERS) {
      handleAlert({
        text: `Please enter a number between 1 and ${MAX_USERS}.`,
        type: 'warning',
      });
      return;
    }

    const room = maxPeople - (users?.length || 0);
    if (requested > room) {
      handleAlert({
        text:
          room <= 0
            ? maxPeople < MAX_USERS
              ? 'You have reached the most people your plan can hold.'
              : `Maximum of ${MAX_USERS} people can be added at once.`
            : `You can only add ${room} more ${room === 1 ? 'person' : 'people'}${
                maxPeople < MAX_USERS ? ' on your plan' : ''
              }.`,
        type: 'warning',
      });
      return;
    }

    addRows(requested);
  };

  const generateNewExtension = (index: number) => {
    const newExtension = generateRandomExtension();
    setValue(`users.[${index}].extension`, newExtension, { shouldValidate: true });
    handleValidateUser({ value: newExtension, type: 'extension' }, index);
  };

  useEffect(() => {
    if (user_info) {
      const obj = {
        label: user_info?.site_detail?.name,
        value: user_info?.site_uuid,
      };
      setValue('site', obj);
    }
  }, [user_info]);

  /* A company billed by Licensing chooses a plan per person on the next step, so
     this step says nothing about seats or cost. */
  useEffect(() => {
    if (!licensed) setIspaymentRequired(licenseInfo.extraCharge);
  }, [licenseInfo.extraCharge, licensed]);

  useEffect(() => {
    if (licensed) return;
    setOrderSummary({
      watchUserLength: users.length,
      availableLicenses: licenseInfo?.available,
      totalPayableUnit: licenseInfo?.extraUnits,
    });
  }, [users.length, licenseInfo?.available, licenseInfo?.extraUnits]);

  useEffect(() => {
    fields.forEach((_, index) => {
      if (!watch(`users.[${index}].extension`)) {
        generateNewExtension(index);
      }
    });
  }, [fields?.length]);

  /* Never point at a person who is no longer there — deleting the last one
     while looking at them would otherwise leave the page blank. */
  useEffect(() => {
    setPage((current) => Math.min(current, Math.max(0, fields.length - 1)));
  }, [fields.length]);

  /* One person at a time hides the others, and with them their errors: filling
     in person one and pressing Continue would look like nothing had happened
     when it was person three that was incomplete. On a refused submit, go to
     the first person who needs something. */
  const handledSubmit = useRef(0);
  useEffect(() => {
    if (!submitCount || submitCount === handledSubmit.current) return;
    handledSubmit.current = submitCount;

    const firstBad = fields.findIndex((_, index) => rowProblem(index));
    if (firstBad >= 0) setPage(firstBad);
  }, [submitCount]);

  return (
    <div className="pad-step1 flex min-h-0 flex-col">
      {/* Where these people work, how many of them there are, and the CSV
          route in - all true of the whole form, so they sit on one row above
          the people rather than being repeated per person. */}
      <section className="pad-ctrl">
        <div className="pad-loc mcm-invite-loc">
          {/* Marked required like the fields below it; the shared Label carries
              the asterisk, `aria-required` says it to a screen reader. */}
          <CustomSelect
            required
            label="Location"
            options={companySiteList?.map((site: { name: string; uuid: string }) => ({
              label: site?.name,
              value: site?.uuid,
            }))}
            placeholder="Select location"
            isLoading={isLoading}
            handleChange={(e: ISELECTVALUE | null) => {
              setValue(`site`, e || { label: '', value: '' }, { shouldValidate: true });
            }}
            value={watch('site')}
            error={errors?.site?.value?.message}
          />
        </div>

        <div className="pad-count">
          <span className="pad-label" id="pad-count-label">
            People
          </span>
          {/* The count is the control: it adds and removes people. A number
              you can type or step with the keyboard, not plain text between two
              buttons. Adding goes through handleAddUser, so the plan and
              10-person limits and their messages are the same everywhere. */}
          <div className="pad-ctr">
            <button
              type="button"
              className="pad-ctr-btn"
              aria-label="Remove the last person"
              title="Remove the last person"
              disabled={fields.length <= 1}
              onClick={removeLastRow}
            >
              <Minus aria-hidden="true" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              role="spinbutton"
              aria-label="Number of people"
              aria-valuemin={1}
              aria-valuemax={Math.max(1, maxPeople)}
              aria-valuenow={fields.length}
              className="pad-ctr-val"
              value={countDraft ?? String(fields.length)}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setCountDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
              onBlur={() => {
                if (countDraft !== null && countDraft !== '') setPeopleCount(Number(countDraft));
                setCountDraft(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setCountDraft(null);
                  if (fields.length < maxPeople) handleAddUser(1);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setCountDraft(null);
                  removeLastRow();
                } else if (e.key === 'Enter') {
                  // Apply the typed number here; Enter must not submit the form.
                  e.preventDefault();
                  if (countDraft !== null && countDraft !== '') setPeopleCount(Number(countDraft));
                  setCountDraft(null);
                }
              }}
            />
            <button
              type="button"
              className="pad-ctr-btn"
              aria-label="Add another person"
              title="Add another person"
              disabled={fields.length >= maxPeople || Boolean(blockedReason)}
              onClick={() => handleAddUser(1)}
            >
              <Plus aria-hidden="true" />
            </button>
            <CustomTooltip
              text={
                purchasableSeats === 'Unlimited'
                  ? `Add up to ${MAX_USERS} people at once. Your plan has no cap on the number of seats you can buy.`
                  : `Add up to ${Math.min(MAX_USERS, Math.max(1, maxPeople))} people at once. Your plan will sell you up to ${purchasableSeats} more seat${purchasableSeats === 1 ? '' : 's'}.`
              }
              side="top"
              className="mcm-infotip"
            >
              <span className="pad-ctr-i" tabIndex={0} aria-label="How many people you can add">
                <Info aria-hidden="true" />
              </span>
            </CustomTooltip>
          </div>
        </div>

        <div className="pad-imp">
          <input
            ref={csvInput}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label="Import people from a CSV file"
            onChange={(e) => {
              void importCsvFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button type="button" className="pk-btn" onClick={() => csvInput.current?.click()}>
            Import CSV
          </button>
          <button type="button" className="pk-btn" onClick={downloadCsvTemplate}>
            Template
          </button>
        </div>
      </section>

      {importReport ? (
        <div className="pk-note warn pad-note" role="status">
          <AlertTriangle aria-hidden="true" />
          <span>
            {importReport.people.length} added
            {importReport.errors.length ? `, ${importReport.errors.length} skipped` : ''}.
            {[...importReport.errors, ...importReport.warnings].slice(0, 6).map((issue, i) => (
              <span key={i} className="block">
                {issue.line ? `Line ${issue.line}: ` : ''}
                {issue.message}
              </span>
            ))}
          </span>
        </div>
      ) : null}

      {limitReason ? (
        <p role="alert" className="pk-note warn pad-note" data-testid="invite-limit">
          <AlertTriangle aria-hidden="true" />
          <span>{limitReason}</span>
        </p>
      ) : null}
      {roleDecision.warning ? (
        <p className="pk-note warn pad-note">
          <AlertTriangle aria-hidden="true" />
          <span>{roleDecision.warning}</span>
        </p>
      ) : null}
      {licenseInfo?.hasLicenseMismatch ? (
        <p className="pk-note warn pad-note">
          <AlertTriangle aria-hidden="true" />
          <span>
            Your plan lists {licenseInfo?.reportedFree} unused licence
            {licenseInfo?.reportedFree === 1 ? '' : 's'}, but billing can only confirm{' '}
            {licenseInfo?.enforcedFree}. We use the lower number so you are not blocked at checkout.
          </span>
        </p>
      ) : null}

      {/* One line saying what is wrong with the list as a whole, so the person
          with the problem is findable without opening each pill. */}
      {clashes.length ? (
        <p role="status" className="pk-note warn pad-note">
          <AlertTriangle aria-hidden="true" />
          <span>{summariseClashes(clashes)}</span>
        </p>
      ) : null}

      {/* One pill per person: who they are as typed, a red mark when something
          on them needs a fix, and their own remove button. Clicking a pill
          shows that person's fields. Always drawn, even for one person, so the
          form does not jump the moment somebody presses the plus. */}
      <div className="pad-pills" role="group" aria-label="People being added">
        {fields.map((field: any, index: number) => {
          const bad = rowProblem(index);
          const current = index === page;
          return (
            <div key={field?.id || index} className={`pad-pill${current ? ' is-on' : ''}${bad ? ' is-bad' : ''}`}>
              <button
                type="button"
                className="pad-pill-main"
                aria-label={`Go to ${rowName(index)}${bad ? ', needs a fix' : ''}`}
                aria-pressed={current}
                title={`${rowName(index)}${bad ? ' — needs a fix' : ''}`}
                onClick={() => setPage(index)}
              >
                <span className="pad-pill-n" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="pad-pill-name">{rowName(index)}</span>
                {bad ? <AlertTriangle className="pad-pill-bad" aria-hidden="true" /> : null}
              </button>
              {fields.length > 1 ? (
                <button
                  type="button"
                  className="pad-pill-x"
                  aria-label={`Remove ${rowName(index)}`}
                  title={`Remove ${rowName(index)}`}
                  onClick={() => removeRow(index)}
                >
                  <X aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {fields?.map((field: any, index: number) => {
        const chosen = chosenRoleOf(index);
        const caution = roleWarning(chosen);
        const extension = watch(`users.[${index}].extension`);
        const flagged = rowProblem(index);
        const starter = describeStarter(
          roleTemplates,
          (users as any[])?.[index]?.role?.value,
          starterTemplates as StarterTemplate[],
        );

        return (
          /* Hidden rather than unmounted. Every person stays registered with
             the form, so their answers and their errors survive switching to
             another pill - unmounting would quietly drop both. */
          <div
            key={field?.id || index}
            hidden={index !== page}
            style={{ display: index === page ? undefined : 'none' }}
            className={`pad-grid3${flagged ? ' is-flagged' : ''}`}
            role="group"
            aria-label={rowName(index)}
          >
            <Input
              required
              aria-required="true"
              label="First name"
              type="text"
              placeholder="First name"
              {...register(`users.${index}.first_name`)}
              error={errors?.users?.[index]?.first_name?.message}
              maxLength={NAME_MAX}
            />

            <Input
              required
              aria-required="true"
              label="Last name"
              type="text"
              placeholder="Last name"
              {...register(`users.${index}.last_name`)}
              error={errors?.users?.[index]?.last_name?.message}
              maxLength={NAME_MAX}
            />

            <Input
              required
              aria-required="true"
              label="Email"
              type="email"
              placeholder="name@company.com"
              maxLength={EMAIL_MAX}
              {...register(`users.${index}.email`)}
              error={emailProblem(index)}
              onChange={(e) => {
                const value = e.target.value;
                setValue(`users.[${index}].email`, value, {
                  shouldValidate: true,
                });
                handleValidateUser({ value, type: 'email' }, index);
              }}
            />

            <div className="pad-field">
              <div className="flex items-center justify-between">
                <Label>
                  Phone <span className="pad-opt">(optional)</span>
                </Label>
                <div className="flex items-start">
                  {phoneProblem(index) ? <ErrorTooltip text={phoneProblem(index)} /> : null}
                </div>
              </div>
              <PhoneInput
                country={phoneCountry}
                value={watch(`users.${index}.phone`)}
                onChange={(value) => {
                  setValue(`users.[${index}].phone`, value, {
                    shouldValidate: true,
                  });
                  /* An empty box is a valid answer, and must not be sent to be
                     checked for duplicates: every blank row would clash with
                     every other blank row. */
                  if (String(value || '').replace(/\D/g, '').length >= 9)
                    handleValidateUser({ value, type: 'phone' }, index);
                }}
                containerClass={`w-full ${phoneProblem(index) ? 'phone-error' : ''}`}
                enableSearch={true}
              />
              {phoneProblem(index) ? <p className="text-xs leading-snug text-red-600">{phoneProblem(index)}</p> : null}
            </div>

            <div className="pad-field">
              <CustomSelect
                required
                label="Role"
                value={displayedRoleSelection(watch(`users.${index}.role`))}
                options={roleList.map(
                  (role: { name: string; role_uuid: string; type: string; uuid: string }) => ({
                    /* The same friendly name every other People screen shows
                       ("Location admin", not MANAGER). A custom role keeps the
                       name the company gave it. */
                    label: roleDisplayName(role?.name),
                    value: role?.type === 'custom' ? role?.uuid : role?.role_uuid,
                  }),
                )}
                handleChange={(e: ISELECTVALUE | null) => {
                  /* Branch on the role's `type`, not its display name: a custom
                     role may legitimately be called "ADMIN". Both ids are set
                     every time - one to the id, the other cleared - because the
                     backend checks custom_role_uuid first, and leaving the old
                     one behind silently kept the custom role. */
                  const picked = roleList.find(
                    (item: any) =>
                      (item?.type === 'custom' ? item?.uuid : item?.role_uuid) === e?.value,
                  );
                  setValue(`users.${index}.role`, storedRoleSelection(picked), {
                    shouldValidate: true,
                  });
                  const isCustomRole = picked?.type === 'custom';
                  setValue(`users.${index}.role_uuid`, isCustomRole ? '' : e?.value || '', {
                    shouldValidate: true,
                  });
                  setValue(`users.${index}.custom_role_uuid`, isCustomRole ? e?.value || '' : '', {
                    shouldValidate: true,
                  });
                }}
                error={errors?.users?.[index]?.role?.value?.message}
                isLoading={isPending}
              />
            </div>

            {/* Extension, with its regenerate button next to it - the button
                acts on this field and nothing else. */}
            <div className="pad-ext">
              <Input
                required
                aria-required="true"
                label="Extension"
                type="text"
                placeholder="Extension"
                inputMode="numeric"
                value={extension}
                error={extensionProblem(index)}
                onChange={(e) => {
                  const value = e.target.value;
                  setValue(`users.[${index}].extension`, value, {
                    shouldValidate: true,
                  });
                  handleValidateUser({ value, type: 'extension' }, index);
                }}
                maxLength={4}
              />
              <button
                type="button"
                className="pk-ib pad-ext-regen"
                aria-label="Pick a different extension"
                title="Pick a different extension"
                onClick={() => generateNewExtension(index)}
              >
                <RefreshCw aria-hidden="true" />
              </button>
            </div>

            {/* What the chosen role actually allows. The names alone do not
                say; the words come from the same place the Default
                permissions screen reads them, so both describe a role alike. */}
            {chosen || flagged ? (
              <div className="pad-roledesc">
                {chosen ? <span>{describeRole(chosen)}</span> : null}
                {chosen && starter ? <span className="block">{starter}</span> : null}
                {chosen && caution ? <span className="pad-roledesc-warn">{caution}</span> : null}
                {flagged ? (
                  <span className="pk-tag bad pad-roledesc-tag">
                    <AlertTriangle aria-hidden="true" />
                    Needs a fix
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}

      {/* Which role new people start on, and why that one - the company's own
          default, or the narrowest role when nobody has chosen one. */}
      {roleDecision.reason ? (
        <div className="pad-infostrip">
          <Info aria-hidden="true" />
          <p>{roleDecision.reason}</p>
        </div>
      ) : null}

      {licenseInfo.extraCharge && !licensed ? (
        <OrderSummary
          mainCustomClass="mt-3"
          customClass="w-full"
          orderSummary={{
            watchUserLength: users?.length,
            availableLicenses: licenseInfo?.available,
            totalPayableUnit: licenseInfo?.extraUnits,
          }}
          dataGetMyPlanDetails={dataGetMyPlanDetails}
          onCalculationChange={setPaymentCalculation}
        />
      ) : null}
    </div>
  );
};

export default AddUserInfo;
