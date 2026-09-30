/* Every location on one page.
 *
 * Company & Locations shows each location as a card you scroll past. That is a
 * fine way to read one location and a poor way to run twelve: to answer "which of
 * our branches has no timezone", or "is anybody actually in the Leeds office", an
 * admin has to open each card in turn and hold the answers in their head.
 * Established business phone systems solve this with a single management table —
 * one row per location, the facts that matter as columns, search and filters
 * across the top, and an export so the list can be taken away.
 *
 * This is that table. Three things on it are worth explaining:
 *
 *   Right now      Whether the location is open, worked out from the company
 *                  opening hours and holidays read on THAT LOCATION'S clock. It
 *                  is the company-wide rule, not a per-location one — there is no
 *                  per-location hours setting in the platform — and every queue,
 *                  menu and number may still carry its own hours that differ. The
 *                  card above the table says so, because a column that quietly
 *                  implied otherwise would be worse than no column.
 *
 *   To complete    The same readiness checks the location cards use
 *                  (src/lib/location-readiness.ts), gathered so the incomplete
 *                  locations can be filtered to in one click.
 *
 *   Timezone       Assigning somebody to a location fills their working-hours
 *                  timezone from it. Several locations can be corrected together.
 *
 *   Phone policies Recording, transcription and AI are the same versioned office
 *                  sections used by the individual Office rules page. Bulk actions
 *                  use one API command and retain per-section conflicts and history.
 *
 * Timezones are written through the ordinary site save, echoing the record back
 * field for field with one value changed. Phone policies never pass through that
 * replacing endpoint, so an address edit cannot overwrite a calling rule.
 */

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Globe2,
  Loader2,
  MapPin,
  SlidersHorizontal,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { AdminPage } from '@/pages/admin-settings/page-shell';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import CustomSelect from '@/components/custom/custom-select';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useSiteHeadcount } from '@/hooks/use-site-headcount';
import { useLocationNumbers } from '@/hooks/use-location-numbers';
import { evaluateLocation } from '@/lib/location-readiness';
import { siteList as fetchSiteList, upsertSite } from '@/services/api';
import countryList from '@/lib/countries.json';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  type CompanyDefaultTemplate,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import { describeTimezoneChangeFromHeadcount } from '@/lib/location-clock';
import { readCompanyHolidays } from '@/lib/company-holiday-import';
import { SITE_HOURS_KEY, readSiteHours, setSiteHours, siteHoursFor, type OperationalHoursBlock } from '@/lib/site-hours';
import LocationHoursDialog from './location-hours-dialog';
import {
  describeWeeklyHours,
  readLineHolidays,
  readWeeklyHours,
  resolveOpenState,
  type HolidayEntry,
} from '@/lib/location-hours';
import {
  bulkSaveOfficePolicies,
  listCompanyOfficePolicies,
  type BulkOfficePolicyChange,
  type CompanyOfficePolicyRows,
  type OfficePolicyRows,
} from '@/lib/site-policy-api';
import {
  readRuleFlags,
  writeRuleFlags,
  type PolicyField,
} from '@/lib/company-rule-flags';

/* Saves run one at a time with a breath between them. The site endpoint is
   shared with the rest of the platform, and a dozen parallel writes from a bulk
   action is how a convenience becomes an outage. */
const BATCH_PAUSE_MS = 150;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type StatusFilter = 'all' | 'attention' | 'complete';
type PolicyFeature = 'recording' | 'transcription' | 'ai_call_monitoring';
type PolicyFilter = 'all' | 'recording_on' | 'recording_off' | 'transcription_on' | 'ai_on';

const POLICY_FIELD: Record<PolicyFeature, PolicyField> = {
  recording: 'recording',
  transcription: 'transcription',
  ai_call_monitoring: 'ai_call_monitoring',
};

const POLICY_LABEL: Record<PolicyFeature, string> = {
  recording: 'Automatic recording',
  transcription: 'Transcription',
  ai_call_monitoring: 'AI monitoring',
};

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value ?? {}));

const featureEnabled = (feature: PolicyFeature, value: any): boolean =>
  feature === 'recording' ? Boolean(value?.automatic?.enabled) : Boolean(value?.enabled ?? value);

const officeFeatureState = (
  companySettings: Record<string, any>,
  officeRows: OfficePolicyRows,
  feature: PolicyFeature,
) => {
  const companyFlags = readRuleFlags(companySettings, POLICY_FIELD[feature]);
  const officeRow = officeRows?.[feature];
  const officeFlags = readRuleFlags(
    officeRow ? { [feature]: officeRow.settings } : null,
    POLICY_FIELD[feature],
  );
  const companyNode = companySettings?.[feature];

  if (companyFlags.locked) {
    return {
      enabled: featureEnabled(feature, companyNode),
      source: 'Company locked',
      locked: true,
    };
  }
  if (officeRow && officeFlags.apply) {
    return {
      enabled: featureEnabled(feature, officeRow.settings),
      source: 'Office',
      locked: officeFlags.locked,
    };
  }
  return {
    enabled: featureEnabled(feature, companyNode),
    source: companyNode == null ? 'Not set' : 'Company',
    locked: false,
  };
};

const nextFeatureSettings = (
  companySettings: Record<string, any>,
  officeRows: OfficePolicyRows,
  feature: PolicyFeature,
  enabled: boolean,
) => {
  const current = officeRows?.[feature]?.settings;
  const base = clone(current ?? companySettings?.[feature] ?? {});
  const next =
    feature === 'recording'
      ? {
          ...base,
          automatic: {
            ...(base?.automatic || {}),
            enabled,
            value: base?.automatic?.value || 'incoming',
            label: base?.automatic?.label || 'Incoming',
          },
        }
      : { ...base, enabled };
  const currentFlags = readRuleFlags({ [feature]: base }, POLICY_FIELD[feature]);
  return writeRuleFlags({ [feature]: next }, POLICY_FIELD[feature], {
    apply: true,
    locked: currentFlags.locked,
  })[feature];
};

/* A cell that may be empty reads better as a dash than as nothing at all. */
const orDash = (value: unknown) => {
  const text = `${value ?? ''}`.trim();
  return text || '—';
};

/* Quoted only where it has to be, so the file opens cleanly in a spreadsheet and
   a name containing a comma does not split into two columns. */
const csvCell = (value: unknown) => {
  const text = `${value ?? ''}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const STATE_STYLE: Record<string, string> = {
  open: 'text-emerald-700',
  closed: 'text-gray-500',
  holiday: 'text-amber-700',
};

const STATE_LABEL: Record<string, string> = {
  open: 'Open',
  closed: 'Closed',
  holiday: 'Holiday',
};

const PolicyBadge = ({ state }: { state: { enabled: boolean; source: string; locked: boolean } }) => (
  <span
    className={`inline-flex min-w-[72px] items-center justify-center rounded-full px-2 py-1 text-[11px] font-semibold ${
      state.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'
    }`}
    title={`${state.enabled ? 'On' : 'Off'} · ${state.source}${state.locked ? ' · locked' : ''}`}
  >
    {state.enabled ? 'On' : 'Off'} · {state.source}
  </span>
);

const LocationManagement = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [country, setCountry] = useState('All');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [policyFilter, setPolicyFilter] = useState<PolicyFilter>('all');
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [bulkZone, setBulkZone] = useState<{ label: string; value: string } | null>(null);
  const [bulkFeature, setBulkFeature] = useState<PolicyFeature>('recording');
  const [bulkFeatureValue, setBulkFeatureValue] = useState<'on' | 'off'>('on');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const { features } = useCompanyFeatures();
  const siteAccess = features?.plan_features?.account_setting?.access?.SITE?.action;
  const canView = Boolean(siteAccess?.view);
  const canEdit = Boolean(siteAccess?.edit);

  const { data: sites = [], isLoading } = useQuery({
    queryKey: ['siteList'],
    queryFn: () => fetchSiteList({ page: 1, limit: 1000 }),
    enabled: canView,
    select: (response: any) => response?.data?.data?.result?.rows || [],
  });

  /* The company opening hours and holiday list. Both live on the reserved
     company template, which is where every other company-wide rule is kept. */
  const {
    data: companyDefaults,
    isLoading: companyDefaultsLoading,
    isError: companyDefaultsFailed,
  } = useQuery<CompanyDefaultTemplate | null>({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    enabled: canView,
    staleTime: 5 * 60 * 1000,
  });

  const {
    data: companyOfficePolicies = {},
    isLoading: policiesLoading,
    isError: policiesError,
  } = useQuery<CompanyOfficePolicyRows>({
    queryKey: ['companyOfficePolicies'],
    queryFn: listCompanyOfficePolicies,
    enabled: canView,
  });

  const companyHours = useMemo(
    () => readWeeklyHours(companyDefaults?.settings?.operational_hours),
    [companyDefaults],
  );

  /* Opening hours a location keeps for itself (audit row 9.2). One section on
     the company record, keyed by site; the router reads the same section
     (patch_site_hours). A location without an entry follows the company hours. */
  const siteHours = useMemo(
    () => readSiteHours((companyDefaults as any)?.settings?.[SITE_HOURS_KEY]),
    [companyDefaults],
  );
  const [hoursFor, setHoursFor] = useState<any | null>(null);
  const { mutate: saveSiteHours, isPending: savingSiteHours } = useMutation({
    mutationFn: (next: { uuid: string; block: OperationalHoursBlock | null }) =>
      saveCompanyDefaults({
        uuid: (companyDefaults as any)?.uuid,
        settings: {
          ...((companyDefaults as any)?.settings || {}),
          [SITE_HOURS_KEY]: setSiteHours(siteHours, next.uuid, next.block),
        },
        greetings: (companyDefaults as any)?.greetings || {},
        only: [SITE_HOURS_KEY],
      }),
    onSuccess: (_res: any, next) => {
      handleAlert({
        text: next.block ? 'Opening hours saved for this location.' : 'This location follows the company hours again.',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      setHoursFor(null);
    },
    onError: () => handleAlert({ text: 'Could not save the opening hours. Nothing was changed.', type: 'error' }),
  });

  /* Saving a location's hours is refused while the company record is still
     loading, already saving, or - the one that loses data - failed to load.
     Every location's hours live in ONE section keyed by site, and `setSiteHours`
     builds the next section from `siteHours`. With the read failed that is `{}`,
     so saving one location writes a section holding that location alone and
     every other location's hours are gone. `only` cannot help: the section being
     emptied is the one this screen declares. */
  const hoursGate = companySaveGate({
    loading: companyDefaultsLoading,
    loadFailed: companyDefaultsFailed,
    saving: savingSiteHours,
  });

  /* Two lists, both marked with where they came from so the precedence rule in
     `findHoliday` can apply: a holiday declared on a line beats a company one on
     the same date. */
  const companyHolidays = useMemo<HolidayEntry[]>(() => {
    const declared = readCompanyHolidays(companyDefaults?.settings).map((holiday) => ({
      title: holiday.title,
      from: holiday.from,
      to: holiday.to,
      repeatsYearly: holiday.repeats_yearly,
      source: 'company' as const,
    }));
    const onCompanyHours = readLineHolidays(companyDefaults?.settings?.operational_hours).map(
      (holiday) => ({ ...holiday, source: 'company' as const }),
    );
    return [...declared, ...onCompanyHours];
  }, [companyDefaults]);

  const siteUuids = useMemo(
    () => sites.map((site: any) => `${site?.uuid || ''}`).filter(Boolean),
    [sites],
  );
  const { counts } = useSiteHeadcount(siteUuids, canView);
  const { bySite } = useLocationNumbers(canView);

  /* Worked out once for the whole table. The instant is fixed per render so every
     row is judged against the same moment — rows resolved a few milliseconds
     apart could otherwise disagree across midnight. */
  const now = useMemo(() => new Date(), [sites, companyDefaults]);

  const rows = useMemo(() => {
    return sites.map((site: any) => {
      const uuid = `${site?.uuid || ''}`;
      const readiness = evaluateLocation(site);
      const ownHours = siteHoursFor(siteHours, uuid);
      const open = resolveOpenState({
        at: now,
        timezone: `${site?.timezone || ''}`.trim() || undefined,
        hours: ownHours ? readWeeklyHours(ownHours) : companyHours,
        holidays: companyHolidays,
      });
      return {
        site,
        uuid,
        readiness,
        open,
        ownHours,
        people: counts[uuid],
        numbers: (bySite[uuid] || []).length,
        policies: {
          recording: officeFeatureState(
            companyDefaults?.settings || {},
            companyOfficePolicies[uuid] || {},
            'recording',
          ),
          transcription: officeFeatureState(
            companyDefaults?.settings || {},
            companyOfficePolicies[uuid] || {},
            'transcription',
          ),
          ai_call_monitoring: officeFeatureState(
            companyDefaults?.settings || {},
            companyOfficePolicies[uuid] || {},
            'ai_call_monitoring',
          ),
        },
      };
    });
  }, [
    sites,
    companyHours,
    companyHolidays,
    siteHours,
    counts,
    bySite,
    now,
    companyDefaults,
    companyOfficePolicies,
  ]);

  const countries = useMemo(() => {
    const found = new Set<string>();
    sites.forEach((site: any) => site?.country && found.add(`${site.country}`));
    return ['All', ...Array.from(found).sort()];
  }, [sites]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row: any) => {
      if (country !== 'All' && row.site?.country !== country) return false;
      if (status === 'attention' && row.readiness.isComplete) return false;
      if (status === 'complete' && !row.readiness.isComplete) return false;
      if (policyFilter === 'recording_on' && !row.policies.recording.enabled) return false;
      if (policyFilter === 'recording_off' && row.policies.recording.enabled) return false;
      if (policyFilter === 'transcription_on' && !row.policies.transcription.enabled) return false;
      if (policyFilter === 'ai_on' && !row.policies.ai_call_monitoring.enabled) return false;
      if (!needle) return true;
      return [row.site?.name, row.site?.city, row.site?.state, row.site?.country, row.site?.address]
        .filter(Boolean)
        .some((value: any) => `${value}`.toLowerCase().includes(needle));
    });
  }, [rows, search, country, status, policyFilter]);

  const selectedRows = useMemo(
    () => visible.filter((row: any) => selected[row.uuid]),
    [visible, selected],
  );

  const allVisibleSelected = Boolean(visible.length) && visible.every((row: any) => selected[row.uuid]);

  /* Only the zones belonging to the countries of the locations being changed. A
     full world list invites picking a zone that has nothing to do with where the
     branch is, and picking one automatically from the country would quietly move
     a branch to the wrong clock in every country that has several. */
  const zoneOptions = useMemo(() => {
    const wanted = new Set(selectedRows.map((row: any) => `${row.site?.country || ''}`));
    const found = new Map<string, string>();
    (countryList as any[]).forEach((entry) => {
      if (!wanted.has(`${entry?.name || ''}`)) return;
      (entry?.timezones || []).forEach((zone: any) => {
        if (zone?.zoneName) found.set(zone.zoneName, `${zone.zoneName} — ${entry.name}`);
      });
    });
    return Array.from(found.entries()).map(([value, label]) => ({ value, label }));
  }, [selectedRows]);

  const attentionCount = rows.filter((row: any) => !row.readiness.isComplete).length;

  const exportCsv = () => {
    const head = [
      'Location',
      'Address',
      'City',
      'State',
      'Country',
      'Postal code',
      'Timezone',
      'Main location',
      'People',
      'Numbers',
      'Right now',
      'Automatic recording',
      'Recording source',
      'Transcription',
      'Transcription source',
      'AI monitoring',
      'AI monitoring source',
      'To complete',
    ];
    /* The whole list, not the filtered view. An export that silently honoured a
       filter is how a partial list gets circulated as the full one. */
    const lines = [head.map(csvCell).join(',')];
    rows.forEach((row: any) => {
      lines.push(
        [
          row.site?.name,
          row.site?.address,
          row.site?.city,
          row.site?.state,
          row.site?.country,
          row.site?.postal_code,
          row.site?.timezone,
          row.site?.is_default === '1' ? 'Yes' : 'No',
          row.people ?? '',
          row.numbers,
          STATE_LABEL[row.open.state],
          row.policies.recording.enabled ? 'On' : 'Off',
          row.policies.recording.source,
          row.policies.transcription.enabled ? 'On' : 'Off',
          row.policies.transcription.source,
          row.policies.ai_call_monitoring.enabled ? 'On' : 'Off',
          row.policies.ai_call_monitoring.source,
          row.readiness.issues.map((issue: any) => issue.label).join('; '),
        ]
          .map(csvCell)
          .join(','),
      );
    });

    /* Leading byte-order mark, so a spreadsheet opens the file as UTF-8 and a
       location name with an accent in it is not mangled. */
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `locations-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  /* Every field is echoed back with one changed, because the save replaces the
     record. The result is then verified against a fresh read rather than assumed:
     a success message for a change the server refused is worse than an error. */
  const { mutate: applyTimezone, isPending: isApplying } = useMutation({
    mutationFn: async (zone: string) => {
      const targets = selectedRows;
      setProgress({ done: 0, total: targets.length });

      for (let index = 0; index < targets.length; index += 1) {
        const site = targets[index].site;
        try {
          await upsertSite({
            siteUUID: site?.uuid,
            name: site?.name,
            address: site?.address,
            country: site?.country,
            state: site?.state,
            city: site?.city,
            postal_code: site?.postal_code,
            caller_id_type: site?.caller_id_type || 'MAIN',
            ...(site?.caller_id_type === 'CUSTOM' && site?.caller_id_name
              ? { caller_id_name: site.caller_id_name }
              : {}),
            timezone: zone,
          });
        } catch {
          /* One refusal must not abandon the rest. What actually changed is
             read back below, so a swallowed error here still shows up as a
             location that did not move. */
        }
        setProgress({ done: index + 1, total: targets.length });
        if (index < targets.length - 1) await pause(BATCH_PAUSE_MS);
      }

      const fresh: any = await fetchSiteList({ page: 1, limit: 1000 });
      const rowsBack: any[] = fresh?.data?.data?.result?.rows || [];
      const moved = targets.filter(
        (target: any) => rowsBack.find((row) => row?.uuid === target.uuid)?.timezone === zone,
      ).length;

      return { moved, total: targets.length };
    },
    onSuccess: ({ moved, total }) => {
      queryClient.invalidateQueries({ queryKey: ['siteList'] });
      setProgress(null);
      setSelected({});
      handleAlert({
        text:
          moved === total
            ? `Timezone set on ${moved} ${moved === 1 ? 'location' : 'locations'}.`
            : `${moved} of ${total} locations were changed. The rest were not accepted by the server and are unchanged.`,
        type: moved === total ? 'success' : 'error',
      });
    },
    onError: () => {
      setProgress(null);
      handleAlert({ text: 'Could not change the timezones. Nothing was changed.', type: 'error' });
    },
  });

  const companyLocksBulkFeature = readRuleFlags(
    companyDefaults?.settings,
    POLICY_FIELD[bulkFeature],
  ).locked;

  const buildBulkPolicyChanges = (
    feature: PolicyFeature,
    enabled: boolean,
  ): BulkOfficePolicyChange[] => {
    const changes = new Map<string, BulkOfficePolicyChange>();
    const add = (siteUuid: string, section: PolicyFeature, value: boolean) => {
      const officeRows = companyOfficePolicies[siteUuid] || {};
      const row = officeRows[section];
      changes.set(`${siteUuid}:${section}`, {
        site_uuid: siteUuid,
        section,
        settings: nextFeatureSettings(
          companyDefaults?.settings || {},
          officeRows,
          section,
          value,
        ),
        version: row?.version || 0,
      });
    };

    selectedRows.forEach((row: any) => {
      add(row.uuid, feature, enabled);
      /* AI cannot run without transcription. Turning AI on therefore makes the
         dependency explicit in the same command. Turning transcription off
         also turns AI off so an impossible state is never written. */
      if (feature === 'ai_call_monitoring' && enabled) add(row.uuid, 'transcription', true);
      if (feature === 'transcription' && !enabled) add(row.uuid, 'ai_call_monitoring', false);
    });

    return Array.from(changes.values());
  };

  const { mutate: applyBulkPolicy, isPending: isApplyingPolicy } = useMutation({
    mutationFn: ({ feature, enabled }: { feature: PolicyFeature; enabled: boolean }) =>
      bulkSaveOfficePolicies(buildBulkPolicyChanges(feature, enabled)),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['companyOfficePolicies'] }),
        queryClient.invalidateQueries({ queryKey: ['officePolicies'] }),
      ]);
      const changed = result.results.filter((item) => item.ok && item.changed).length;
      const unchanged = result.results.filter((item) => item.ok && !item.changed).length;
      const failed = result.results.filter((item) => !item.ok).length;
      const conflicts = result.results.filter((item) => item.conflict).length;
      if (!failed) setSelected({});
      handleAlert({
        text: result.preview_only
          ? `Nothing was changed. ${failed} update${failed === 1 ? '' : 's'} require review before this command can run.`
          : failed
          ? `${changed} updates saved; ${failed} failed${conflicts ? ` (${conflicts} changed by another admin)` : ''}. Refresh and review the selected offices.`
          : `${changed} updates saved${unchanged ? `; ${unchanged} already matched` : ''}. Every change is versioned and audited.`,
        type: failed ? 'error' : 'success',
      });
    },
    onError: () => {
      handleAlert({
        text: 'The bulk office-policy command could not be completed. No successful result was reported.',
        type: 'error',
      });
    },
  });

  if (!canView) {
    return (
      <AdminPage
        section="Company"
        title="Location management"
        description="Every location your company works from, side by side."
      >
        <div className="p-6 text-center text-sm text-gray-600">
          You do not have permission to view locations.
        </div>
      </AdminPage>
    );
  }

  return (
    <AdminPage
      section="Company"
      title="Location management"
      description="Every location your company works from, side by side — so you can compare them without opening each one."
      actions={
        <Button type="button" variant="outline" onClick={exportCsv} disabled={!rows.length}>
          <Download className="h-3.5 w-3.5" />
          Export list
        </Button>
      }
      filters={
        <div className="flex w-full flex-wrap items-center gap-2">
          <div className="min-w-[220px] flex-1">
            <Input
              placeholder="Search locations"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className="min-w-[180px]">
            <CustomSelect
              placeholder="Country"
              options={countries.map((name) => ({ label: name, value: name }))}
              value={{ label: country, value: country }}
              handleChange={(option: any) => setCountry(option?.value || 'All')}
            />
          </div>
          <div className="min-w-[200px]">
            <CustomSelect
              placeholder="Status"
              options={[
                { label: 'All locations', value: 'all' },
                { label: `Needs attention (${attentionCount})`, value: 'attention' },
                { label: 'Details complete', value: 'complete' },
              ]}
              value={{
                label:
                  status === 'all'
                    ? 'All locations'
                    : status === 'attention'
                      ? `Needs attention (${attentionCount})`
                      : 'Details complete',
                value: status,
              }}
              handleChange={(option: any) => setStatus((option?.value as StatusFilter) || 'all')}
            />
          </div>
          <div className="min-w-[210px]">
            <CustomSelect
              placeholder="Phone-policy filter"
              options={[
                { label: 'All phone policies', value: 'all' },
                { label: 'Recording on', value: 'recording_on' },
                { label: 'Recording off', value: 'recording_off' },
                { label: 'Transcription on', value: 'transcription_on' },
                { label: 'AI monitoring on', value: 'ai_on' },
              ]}
              value={
                [
                  { label: 'All phone policies', value: 'all' },
                  { label: 'Recording on', value: 'recording_on' },
                  { label: 'Recording off', value: 'recording_off' },
                  { label: 'Transcription on', value: 'transcription_on' },
                  { label: 'AI monitoring on', value: 'ai_on' },
                ].find((option) => option.value === policyFilter) || null
              }
              handleChange={(option: any) =>
                setPolicyFilter((option?.value as PolicyFilter) || 'all')
              }
            />
          </div>
          <span className="ml-auto text-xs font-medium text-gray-500">
            {visible.length} of {rows.length}
          </span>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        <SettingCard
          title="What this table is telling you"
          description="Two of these columns are worked out rather than stored, so it is worth knowing where the numbers come from."
          icon={<Globe2 className="h-4 w-4" />}
          note={
            <>
              &ldquo;Right now&rdquo; uses a location&rsquo;s own opening hours when it has them
              (the Hours column), otherwise your company opening hours (
              {describeWeeklyHours(companyHours)}), plus your company holidays, all read on that
              location&rsquo;s own clock. A call to a number at a closed location is sent where that
              number, queue or menu sends closed-hours calls once the router update is live.
            </>
          }
        >
          <SettingRow
            label="Right now"
            /* THIS SENTENCE USED TO BE UNTRUE, and it is the screen's own claim
               about its own column. It said opening hours are "judged on the
               location's timezone rather than yours". The switch never reads
               `sites.timezone`: `dialplan_service.py` selects from `sites` twice
               (line 523 for caller ID, line 1809 for tenant ownership) and
               neither takes the timezone. The only clock a call is judged on is
               `regional.timezone.value` inside the operational-hours node the
               switch was handed — the person's own copy, taken once when they
               were assigned. Measured on 181, 20 Sep 2026: of 146 people with a
               location, 131 carry a clock, 127 of those match their location, 4
               do not, and 15 carry none at all and are judged on UTC.

               The preview below IS judged on the location's zone, which is why
               the row can still say "right now" honestly — it is this screen's
               own calculation, not the switch's. */
            description="The preview below uses each location's own timezone. A real call does not: a person is judged on the clock copied onto them when they were assigned, so changing a location later does not move anybody already in it, and a person who was never given one is judged on UTC."
            control={
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700">
                <Clock className="h-3.5 w-3.5 text-gray-400" />
                {describeWeeklyHours(companyHours)}
              </span>
            }
          />
          <SettingRow
            label="To complete"
            description="Address, city, country and timezone are what a location needs before people and numbers can safely be put in it. Filter to “Needs attention” to see only the locations missing something."
            control={
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700">
                <AlertTriangle className="h-3.5 w-3.5 text-gray-400" />
                {attentionCount} of {rows.length}
              </span>
            }
          />
        </SettingCard>

        {canEdit ? (
          <SettingCard
            title="Change several locations at once"
            description="Tick the locations in the table, then set the one thing that changes behaviour for everybody there."
            icon={<Clock className="h-4 w-4" />}
          >
            <SettingRow
              label="Timezone"
              description="Assigning somebody to a location fills in their working-hours timezone from it, so a branch with no timezone hands its people the account default. Only the zones belonging to the selected locations' countries are offered — picking one automatically would move a branch to the wrong clock in every country that has more than one."
            >
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[260px]">
                  <CustomSelect
                    label="Set timezone to"
                    placeholder={
                      selectedRows.length ? 'Select a timezone' : 'Tick some locations first'
                    }
                    options={zoneOptions}
                    value={bulkZone}
                    handleChange={(option: any) => setBulkZone(option)}
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  disabled={!selectedRows.length || !bulkZone?.value || isApplying}
                  onClick={() => bulkZone?.value && applyTimezone(bulkZone.value)}
                >
                  {isApplying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Apply to {selectedRows.length}{' '}
                  {selectedRows.length === 1 ? 'location' : 'locations'}
                </Button>
                {progress ? (
                  <span className="text-xs font-medium text-gray-500">
                    Saved {progress.done} of {progress.total}…
                  </span>
                ) : null}
              </div>

              {/* WHAT THIS BUTTON WILL AND WILL NOT DO, before it is pressed.
                *
                * An admin moving a branch to a new zone reasonably expects that
                * branch's people to move with it. They do not. The zone reaches
                * a call only by having been copied onto a person at assignment,
                * so this changes the record and nobody's working hours.
                *
                * Counted, not listed: the headcount already on this screen comes
                * from one `limit: 1` request per location, and pulling four
                * thousand people's settings to say something this screen can say
                * without them would be the wrong trade. The wording is in
                * `src/lib/location-clock.ts` with its own tests. */}
              {bulkZone?.value && selectedRows.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-1.5">
                  {selectedRows.map((row: any) => (
                    <li
                      key={row.uuid}
                      className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
                    >
                      {describeTimezoneChangeFromHeadcount(
                        row?.site?.name,
                        counts[row.uuid],
                        bulkZone.value,
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </SettingRow>
            <SettingRow
              label="Phone and AI policy"
              description="Apply one versioned office rule to every selected location in a single command. Enabling AI also enables transcription; disabling transcription also disables AI. Company locks are never bypassed."
            >
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[220px]">
                  <CustomSelect
                    label="Setting"
                    options={(Object.keys(POLICY_LABEL) as PolicyFeature[]).map((value) => ({
                      label: POLICY_LABEL[value],
                      value,
                    }))}
                    value={{ label: POLICY_LABEL[bulkFeature], value: bulkFeature }}
                    handleChange={(option: any) =>
                      setBulkFeature((option?.value as PolicyFeature) || 'recording')
                    }
                  />
                </div>
                <div className="min-w-[140px]">
                  <CustomSelect
                    label="Set to"
                    options={[
                      { label: 'On', value: 'on' },
                      { label: 'Off', value: 'off' },
                    ]}
                    value={{
                      label: bulkFeatureValue === 'on' ? 'On' : 'Off',
                      value: bulkFeatureValue,
                    }}
                    handleChange={(option: any) =>
                      setBulkFeatureValue(option?.value === 'off' ? 'off' : 'on')
                    }
                  />
                </div>
                <Button
                  type="button"
                  variant="primary"
                  disabled={
                    !selectedRows.length ||
                    policiesLoading ||
                    policiesError ||
                    companyLocksBulkFeature ||
                    isApplyingPolicy
                  }
                  onClick={() =>
                    applyBulkPolicy({ feature: bulkFeature, enabled: bulkFeatureValue === 'on' })
                  }
                >
                  {isApplyingPolicy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Apply to {selectedRows.length}{' '}
                  {selectedRows.length === 1 ? 'location' : 'locations'}
                </Button>
                {companyLocksBulkFeature ? (
                  <span className="max-w-[360px] text-xs font-medium text-amber-700">
                    The company has locked {POLICY_LABEL[bulkFeature].toLowerCase()}, so offices
                    cannot override it.
                  </span>
                ) : policiesError ? (
                  <span className="text-xs font-medium text-red-700">
                    Office policy versions could not be loaded. Bulk saving is disabled.
                  </span>
                ) : (
                  <span className="max-w-[360px] text-xs text-gray-500">
                    Changes apply immediately and appear in each office&rsquo;s history with one shared
                    correlation ID.
                  </span>
                )}
              </div>
            </SettingRow>
          </SettingCard>
        ) : null}

        {/* No card of its own: `AdminPage` already puts its children inside the
            panel and the scrolling table wrapper. */}
        <div className="overflow-x-auto">
          <table>
              <thead>
                <tr>
                  {canEdit ? (
                    <th style={{ width: 36 }}>
                      <Checkbox
                        checked={allVisibleSelected}
                        onCheckedChange={(checked: boolean | 'indeterminate') => {
                          const next = Boolean(checked);
                          setSelected((previous) => {
                            const updated = { ...previous };
                            visible.forEach((row: any) => {
                              updated[row.uuid] = next;
                            });
                            return updated;
                          });
                        }}
                        aria-label="Select all visible locations"
                      />
                    </th>
                  ) : null}
                  <th>Location</th>
                  <th>Where</th>
                  <th>Timezone</th>
                  <th>Hours</th>
                  <th>Right now</th>
                  <th>Recording</th>
                  <th>Transcription</th>
                  <th>AI monitoring</th>
                  <th>People</th>
                  <th>Numbers</th>
                  <th>To complete</th>
                  {canEdit ? <th>Rules</th> : null}
                </tr>
              </thead>
              <tbody>
                {isLoading || policiesLoading ? (
                  <tr>
                    <td colSpan={canEdit ? 13 : 11}>
                      <div className="flex justify-center p-6">
                        <Loader variant="blue" size="md" />
                      </div>
                    </td>
                  </tr>
                ) : !visible.length ? (
                  <tr>
                    <td colSpan={canEdit ? 13 : 11}>
                      <div className="p-6 text-center text-sm text-gray-600">
                        {rows.length
                          ? 'No locations match those filters.'
                          : 'No locations yet. Add one from Company & Locations.'}
                      </div>
                    </td>
                  </tr>
                ) : (
                  visible.map((row: any) => (
                    <tr key={row.uuid}>
                      {canEdit ? (
                        <td>
                          <Checkbox
                            checked={Boolean(selected[row.uuid])}
                            onCheckedChange={(checked: boolean | 'indeterminate') =>
                              setSelected((prev) => ({ ...prev, [row.uuid]: Boolean(checked) }))
                            }
                            aria-label={`Select ${row.site?.name || 'location'}`}
                          />
                        </td>
                      ) : null}
                      <td>
                        <div className="list-row-name flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5 text-gray-400" />
                          {orDash(row.site?.name)}
                          {row.site?.is_default === '1' ? (
                            <span className="tag acc">Main</span>
                          ) : null}
                        </div>
                        <div className="list-row-sub">{orDash(row.site?.address)}</div>
                      </td>
                      <td>
                        {orDash(
                          [row.site?.city, row.site?.state, row.site?.country]
                            .filter(Boolean)
                            .join(', '),
                        )}
                      </td>
                      <td>
                        <span className="mono">{orDash(row.site?.timezone)}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="text-xs font-medium text-primary hover:underline disabled:cursor-default disabled:text-gray-600 disabled:no-underline"
                          onClick={() => setHoursFor(row.site)}
                          disabled={!canEdit}
                          title={row.ownHours ? describeWeeklyHours(readWeeklyHours(row.ownHours)) : 'Follows the company hours'}
                        >
                          {row.ownHours ? 'Own hours' : 'Company hours'}
                        </button>
                      </td>
                      <td>
                        <span
                          className={`text-xs font-semibold ${STATE_STYLE[row.open.state]}`}
                          title={row.open.reason}
                        >
                          {STATE_LABEL[row.open.state]}
                        </span>
                      </td>
                      <td>
                        <PolicyBadge state={row.policies.recording} />
                      </td>
                      <td>
                        <PolicyBadge state={row.policies.transcription} />
                      </td>
                      <td>
                        <PolicyBadge state={row.policies.ai_call_monitoring} />
                      </td>
                      <td>{row.people === undefined ? '—' : row.people}</td>
                      <td>{row.numbers}</td>
                      <td>
                        {row.readiness.isComplete ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Complete
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              row.readiness.requiredMissing > 0 ? 'text-amber-700' : 'text-gray-600'
                            }`}
                            title={row.readiness.issues
                              .map((issue: any) => issue.consequence)
                              .join(' ')}
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {row.readiness.issues.map((issue: any) => issue.label).join(', ')}
                          </span>
                        )}
                      </td>
                      {canEdit ? (
                        <td>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              navigate(`/admin-settings/company/locations/${row.uuid}/policies`)
                            }
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Office rules
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
            </tbody>
          </table>
        </div>
      </div>
          <LocationHoursDialog
        open={Boolean(hoursFor)}
        siteName={`${hoursFor?.name || ''}`}
        timezone={`${hoursFor?.timezone || ''}`.trim() || undefined}
        block={hoursFor ? siteHoursFor(siteHours, `${hoursFor?.uuid || ''}`) : null}
        saving={savingSiteHours}
        onSave={(block) => {
          if (!hoursGate.canSave) {
            handleAlert({ text: hoursGate.reason as string, type: 'error' });
            return;
          }
          if (hoursFor) saveSiteHours({ uuid: `${hoursFor.uuid}`, block });
        }}
        onClose={() => setHoursFor(null)}
      />
</AdminPage>
  );
};

export default LocationManagement;
