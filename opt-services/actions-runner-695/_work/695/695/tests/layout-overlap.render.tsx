/* Render a real screen to static HTML so its LAYOUT can be measured in a
 * browser with the app's own stylesheet.
 *
 * Why this exists: a flex item may be shrunk below its own content, and the
 * department's Settings & Permissions step did exactly that - the settings
 * block collapsed to zero height and its rows were painted over the Open/Closed
 * panel beneath it. Nothing in a type check or a static render can see that;
 * only boxes on a page can.
 *
 *     node tests/layout-overlap-render.cjs <screen> <out.html>
 */
import { writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactElement } from 'react';

import NewDepartment from '@/pages/admin-settings/phone-systems/departments/new-department';
import { DEPARTMENT_TAB_CONSTANT } from '@/pages/admin-settings/phone-systems/departments/new-department/consts';
import AddCallQueue from '@/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue';
import AddEditIvrMenu from '@/pages/admin-settings/phone-systems/ivr-menus/add-edit-ivr';
import { OFFICE_POLICY_CATALOG_QUERY_KEY } from '@/lib/site-policy-api';
import { COMPANY_DEFAULTS_QUERY_KEY } from '@/lib/company-defaults';

/* The contract catalogue in the shape the routing capability reads, so the
   Open/Closed panel is on the page rather than hidden behind a capability. */
const CATALOG = {
  registry_version: 4,
  office_sections: [
    {
      key: 'routing_options',
      label: 'Open and closed routing',
      fields: [{ key: 'routing_options', label: 'Routing options' }],
    },
  ],
};

const SCREENS: Record<string, () => ReactElement> = {
  department: () => (
    <NewDepartment
      rowData={null}
      setDrawerState={() => {}}
      initialStep={DEPARTMENT_TAB_CONSTANT.SETTING_PERMISSIONS}
    />
  ),
  'call-queue': () => (
    <AddCallQueue drawerState queueDetails={{ _id: 'q-1' }} setDrawerState={() => {}} tabSlug="settings" />
  ),
  'ivr-menu': () => (
    <AddEditIvrMenu setDrawerState={() => {}} initialData={null} tabSlug="settings" />
  ),
};

const [screen, out] = process.argv.slice(2);
const build = SCREENS[screen];
if (!build || !out) {
  console.error(`usage: <screen> <out.html>   screens: ${Object.keys(SCREENS).join(', ')}`);
  process.exit(2);
}

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
});
client.setQueryData(OFFICE_POLICY_CATALOG_QUERY_KEY as any, CATALOG as any);
client.setQueryData(COMPANY_DEFAULTS_QUERY_KEY as any, { settings: {} } as any);
client.setQueryData(['siteList'], [] as any);
client.setQueryData(['getIVRList', undefined], [] as any);
client.setQueryData(['useGetSite'], [] as any);

writeFileSync(
  out,
  renderToStaticMarkup(
    <MemoryRouter initialEntries={['/']}>
      <QueryClientProvider client={client}>
        <Routes>
          <Route path="*" element={build()} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  ),
);
