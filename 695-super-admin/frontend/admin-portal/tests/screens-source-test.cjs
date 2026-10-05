/* The screens, read as source: the wiring a unit test of a pure module cannot
 * see, and a browser would only show on the day it broke.
 *
 * Each block is a defect that was traced on these screens, held shut by
 * asserting what the source now does - and, beside it, a control: the same
 * check run against the sentence the old code had, to prove the check can
 * tell the two apart.
 */
const fs = require('fs');
const path = require('path');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const SRC = path.join(__dirname, '..', 'src');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
/* Code only: a comment that describes the old defect is not the defect. */
const code = (rel) => read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');
const exists = (rel) => fs.existsSync(path.join(SRC, rel));

console.log('  --- the plan form keeps the product line a plan has ---');
{
  const form = code('components/Plans/AddPlanDrawer.tsx');
  t('the line sent is the one the form shows, through productLineForPayload', /product_line:\s*productLineForPayload\(product_line\)/.test(form));
  t('it is never BUSINESS by default', !/product_line:\s*product_line\?\.value\s*\|\|\s*"BUSINESS"/.test(form));
  t('a plan opens on its own line, through productLineOption', /setValue\("product_line",\s*productLineOption\(initialData\)\)/.test(form));
  t('and never falls back to the first option', !/ProductLineOptions\[0\]/.test(form));
  t('control: the old payload line would be caught', /product_line:\s*product_line\?\.value\s*\|\|\s*"BUSINESS"/.test('product_line: product_line?.value || "BUSINESS",'));
  const constants = code('components/Plans/constant.ts');
  t('the options are the five lines of lib/planForm', /ProductLineOptions\s*=\s*productLineOptions\(\)/.test(constants));
  t('nothing is chosen for a new plan', /product_line:\s*null/.test(constants));
  const schema = code('components/Plans/schema.ts');
  t('the form\'s rules accept CX', /oneOf\(\["BUSINESS", "SELL", "CX", "SUPPORT", "AI"\]/.test(schema));
}

console.log('  --- the add-on form cannot save before the plans and its own settings have loaded ---');
{
  const form = code('components/AddOns/UpsertAddOn.tsx');
  t('whether Save is allowed is asked of saveGuard, with both things', /saveGuard\(\{\s*plans:\s*plans\.status,\s*addon:\s*addonStatus\s*\}\)/.test(form));
  t('the Save button is off while it is not', /disabled=\{!guard\.allowed \|\| isPending\}/.test(form));
  t('and a submit that got through anyway sends nothing', /if \(!guard\.allowed \|\| !table \|\| problemCount > 0 \|\| isPending\) \{[\s\S]{0,400}?return;/.test(form));
  t('the add-on\'s settings are read fresh when the form opens', /useAllAddons\(\{\s*freshOnMount:\s*true\s*\}\)/.test(form) && /answeredSinceOpen/.test(form));
  t('the per-plan settings sent are the table\'s, built from what was loaded', /payloadFromForm\(values, table, grants, stored\)/.test(form) && /buildTable\(/.test(form));
  t('the rows are no longer found by looking each stored setting up in the plan list', !/planRows\?\.find\(/.test(form) && !/usePlanList/.test(form));
  t('control: the old lookup would be caught', /planRows\?\.find\(/.test('const plan = planRows?.find((p) => p?.uuid === o?.plan_uuid);'));
  t('grants that do not parse stop the save and are counted', /\(rawError \? 1 : 0\)/.test(form) && !/catch\s*\{\s*return;/.test(form));
  t('the position in the list has a field', /id="addon-order"/.test(form) && /sort_order/.test(form));
  t('when the server refuses, its sentence is kept and shown', /onError:\s*\(error\)\s*=>\s*setRefusal\(upsertRefusal\(error, lastSent\.current\)\)/.test(form) && /The server refused the save/.test(form));
  t('every plan is in the table, through the shared picker', /<PlanPicker[\s\S]{0,400}?rowControl=\{rowControl\}/.test(form));
}

console.log('  --- a company\'s plan change ---');
{
  const one = code('components/Company/ManageCompanyDrawer.tsx');
  t('the plan is chosen in the shared picker', /<PlanPicker[\s\S]{0,600}?currentUuid=\{currentPlanUuid\}/.test(one));
  t('it no longer offers only the active plans in a select', !/CustomSelect/.test(one) && !/planOptions/.test(one));
  t('what the change does is said before it is saved', /planChangeEffects\(\{/.test(one) && /<ChangeEffects /.test(one));
  t('Save is off for what the server would refuse', /canSubmit=\{allPlans\.status === "ready" && !!chosenPlan && planEffects\.blockers\.length === 0\}/.test(one));
  t('the body is built in one place, with the plan\'s id as it came', /planChangeBody\(\{\s*companyUuid:\s*uuid,\s*plan:\s*chosenPlan/.test(one));
  t('a refusal is shown beside the plan, in the server\'s words', /setPlanRefusal\(refusalOf\(e\)\.message\)/.test(one) && /The server refused this change:/.test(one));
  t('and the form stays as it was: the reason is not cleared on a refusal', /catch \(e\) \{[\s\S]{0,300}?setPlanRefusal[\s\S]{0,500}?return false;/.test(one) && !/catch \(e\) \{[\s\S]{0,800}?setPlanReason\(""\)[\s\S]{0,200}?return false;/.test(one));
  t('the reason is still required', /reason=\{planReason\}/.test(one) && !/reasonRequired=\{false\}/.test(one));
  const many = code('components/Company/BulkManageDrawer.tsx');
  t('the bulk drawer uses the same picker', /<PlanPicker/.test(many) && !/CustomSelect/.test(many));
  t('and says what the change does to each company', /bulkPlanChangeLines\(/.test(many));
  t('and shows what the server refused beside the plan', /planRefusals\.map/.test(many) && /refusalOf\(e\)\.message/.test(many));
}

console.log('  --- the plan form: what a plan includes, and sold by sales only ---');
{
  const form = code('components/Plans/AddPlanDrawer.tsx');
  for (const field of ['free_calls', 'free_sms', 'free_outbound_mms']) {
    t(`${field} is sent, through allowanceForPayload (an empty box is null, not 0)`, new RegExp(`${field}:\\s*allowanceForPayload\\(getValues\\("${field}"\\)\\)`).test(form));
  }
  t('each has a box, read from the plan as it is stored', /PLAN_ALLOWANCES\.map\(/.test(form) && /setValue\(allowance\.field, allowanceText\(initialData\?\.\[allowance\.field\]\)\)/.test(form));
  t('the boxes say "not set", they are not filled with 0', /placeholder="not set"/.test(form));
  t('sold by sales only is sent, and read back', /sales_led:\s*getValues\("sales_led"\) \? 1 : 0/.test(form) && /setValue\("sales_led", salesLedFromRow\(initialData\)\)/.test(form));
}

console.log('  --- the Plans list ---');
{
  const list = code('components/Plans/index.tsx');
  t('every plan is read once, and the filters work on what was read', /useAllPlans\(\)/.test(list) && /matchesFilters\(plan, filters\)/.test(list) && !/CommonTable/.test(list));
  t('activate and deactivate open a notice first', /setStatusChange\(\{ plan, to: "A" \}\)/.test(list) && /setStatusChange\(\{ plan, to: "D" \}\)/.test(list) && /statusChangeNotice\(statusChange\.plan, statusChange\.to\)/.test(list));
  t('and the status is only changed from that notice', (list.match(/statusMutation\.mutate\(/g) || []).length === 1 && /onSubmit=\{\(\) => statusChange && statusMutation\.mutate\(/.test(list));
  t('a plan with companies on it cannot be deleted from the notice', /hideSubmit=\{!removal\?\.allowed\}/.test(list) && /deleteNotice\(deleting\)/.test(list));
  t('the columns only a newer server can fill are left out when no row carries them', /showCompanies \? /.test(list) && /showAddons \? /.test(list));
  t('loading, empty, refused and failed are drawn by the shared states', /listStateFor\(/.test(list));
  /* Since 19-plans: from 1024 px the list scrolls in its own box; below, the plans are cards and the page scrolls. */
  t('the list scrolls inside its own box', /lg:min-h-0 lg:flex-1 lg:overflow-auto/.test(list));
  t('there is a Pricing page view', /<PricingPageView /.test(list) && exists('components/Plans/PricingPageView.tsx'));
  const pricing = code('components/Plans/PricingPageView.tsx');
  t('which lays the plans out with the shared order, and lists the rest underneath', /pricingPageLayout\(plans\)/.test(pricing) && /Not on the page/.test(pricing) && /line\.publicNote/.test(pricing));
  t('and says when "shown" was worked out here', /PRICING_DERIVED_NOTE/.test(pricing));
}

console.log('  --- the Add-ons list and the named figures ---');
{
  const list = code('components/AddOns/index.tsx');
  t('the "does nothing" warning is the module\'s, shown where it gives one', /effectOf\(row\)/.test(list) && /<EffectBadge effect=\{addon\.effect\} \/>/.test(list) && /effect\.warning \? \(/.test(list));
  t('on how many plans, counted against the whole plan list', /planCountsOf\(row, planUuids\)/.test(list));
  t('activate and deactivate say first what they will do', /addonStatusNotice\(statusChange\.row, statusChange\.to\)/.test(list) && (list.match(/statusMutation\.mutate\(/g) || []).length === 1);
  t('no Delete is offered: the server never removes an add-on', !/deleteAddon/.test(list) && !/name: "Delete"/.test(list));
  t('loading, empty, refused and failed are drawn by the shared states', /listStateFor\(/.test(list));
  const form = code('components/AddOns/UpsertAddOn.tsx');
  t('the figures the platform reads have a field each', /fieldsFor\(values\.addon_key, grants\)/.test(form) && /namedFields\.map\(/.test(form));
  t('"Not set" is a choice, and takes the key out', /Not set/.test(form) && /setGrant\(grants, field\.key, null\)/.test(form));
  t('a figure that is switched on and not typed stops the save', /draftProblems\.length/.test(form));
}

console.log('  --- a plan\'s add-ons, set in place in the plan form ---');
{
  const form = code('components/Plans/AddPlanDrawer.tsx');
  t('the plan form holds the section', /<PlanAddonsEditor plan=\{described\} \/>/.test(form));
  t('Cancel asks first when something is unsaved', /if \(mayCloseDrawer\(\)\) dispatch\(setCloseDrawer\(\)\)/.test(form));
  t('and so does saving the plan, which closes the form', /if \(!mayCloseDrawer\(undefined, planQuestion\)\) return;\s*mutateAddFeatures\(payload\)/.test(form));
  const editor = code('components/Plans/PlanAddonsEditor.tsx');
  t('it reads the add-ons fresh, and waits for that answer before anything can be set', /useAllAddons\(\{\s*freshOnMount:\s*true\s*\}\)/.test(editor) && /!fresh && !addonsQuery\.lastReadFailed\)\) return <ListLoading/.test(editor));
  t('only this plan\'s changed rows are sent', /saver\.save\(edits, \[planUuid\]\)/.test(editor) && /changedCells\(addons, \[planUuid\], edits\)/.test(editor));
  t('Save is off with nothing changed', /disabled=\{!count \|\| problems > 0 \|\| saver\.isSaving\}/.test(editor));
  t('unsaved rows guard the way out, as part of the drawer', /useLeaveGuard\(count \? [^\n]*, "drawer"\);/.test(editor));
  t('each row says what was saved or what the server said', /<CellOutcome result=\{saver\.results\[key\]\} \/>/.test(editor));
  t('it says when a change takes effect', /WHEN_IT_TAKES_EFFECT\.map/.test(editor));
  t('the fax add-on is marked on a plan with no fax rate card', /isFaxAddon\(addon\.key\) && !plan\.hasFaxRates/.test(editor));
  const drawer = code('Widgets/SideDrawer/index.tsx');
  t('the side drawer\'s own close button asks too', /else if \(mayCloseDrawer\(\)\)/.test(drawer));
}

console.log('  --- Add-ons by plan ---');
{
  const grid = code('components/AddOns/AddonsByPlan.tsx');
  t('nothing can be changed or sent until plans, add-ons and settings have all been read', /if \(plans\.status === "loading" \|\| addonsQuery\.status === "loading" \|\| !fresh\) return <ListLoading/.test(grid));
  t('that return comes before the grid and its Save are drawn', grid.indexOf('return <ListLoading') < grid.indexOf('<table') && grid.indexOf('return <ListLoading') < grid.indexOf('onClick={save}'));
  t('an unchanged grid has nothing to send: Save is off', /disabled=\{!count \|\| problems > 0 \|\| saver\.isSaving\}/.test(grid));
  t('every plan is a row - no plan is filtered out before the filters the page shows', /plans\.plans\.filter\(\(plan\) => \{/.test(grid) && !/plan\.active &&/.test(grid.split('const listed')[0]));
  t('the header row and the first column stay in place', /sticky left-0 top-0 z-30/.test(grid) && /sticky top-0 z-20/.test(grid) && /sticky left-0 z-10/.test(grid));
  t('the grid scrolls in its own box', /overflow-auto/.test(grid));
  t('a cell uses the same control as the add-on form\'s table', /<OverrideControl/.test(grid) && /<OverrideControl/.test(code('components/AddOns/UpsertAddOn.tsx')) && /<OverrideControl/.test(code('components/Plans/PlanAddonsEditor.tsx')));
  t('leaving with unsaved cells asks first: tab, route and window', /useLeaveGuard\(count \? /.test(grid) && !/useBlocker/.test(grid) && /mayLeave\(\)/.test(code('components/AddOns/index.tsx')));
  const saver = code('components/AddOns/useCellSaver.ts');
  t('the add-ons are read again before anything is sent', /fetchQuery\(\{ queryKey: ALL_ADDONS_KEY, queryFn: fetchAllAddons, staleTime: 0 \}\)/.test(saver));
  t('one request per changed cell, each from what the last one left', /for \(const cell of cells\)/.test(saver) && /await upsertAddon\(step\.payload\)/.test(saver) && /storedNow\.set\(addon\.uuid, step\.storedAfter\)/.test(saver));
  t('a refusal is kept as the server\'s sentence and the run goes on', /catch \(error\) \{[\s\S]{0,200}?upsertRefusal\(error, step\.payload\)/.test(saver) && !/catch \(error\) \{[\s\S]{0,400}?break;/.test(saver));
}

console.log('  --- every way out asks while something is unsaved ---');
{
  const hook = code('lib/useLeaveGuard.ts');
  t('a screen\'s guard is registered while it has a question, and the window asks before it is closed or reloaded', /setLeaveGuard\(\(\) => question, where\)/.test(hook) && /beforeunload/.test(hook) && /if \(question === null\) return undefined;/.test(hook));
  const form = code('components/AddOns/UpsertAddOn.tsx');
  t('the add-on form guards what is typed into it, its per-plan table and its grants', /useLeaveGuard\(/.test(form) && /addonFormLeaveQuestion\(\{ fields: changedFields\(opened\.current\.values, values\)\.length, plans: changed, grants: /.test(form));
  t('its Cancel asks', /const cancel = \(\) => \{\s*if \(mayCloseDrawer\(\)\) dispatch\(setCloseDrawer\(\)\);/.test(form) && /onClick=\{cancel\}>\s*Cancel/.test(form));
  t('it is guarded as part of the drawer: closing it does not ask about the page underneath', /\n\s*"drawer",\n\s*\);\n\s*const cancel/.test(form));
  t('saving does not ask', /onSuccess: \(answer\) => \{[\s\S]{0,400}?dispatch\(setCloseDrawer\(\)\);/.test(form) && /opened\.current && !isPending/.test(form));
  const planForm = code('components/Plans/AddPlanDrawer.tsx');
  t('the plan form guards the plan itself: every field and the features, compared with what it opened with', /const heldNow = JSON\.stringify\(\[watch\(\), payloadprop\]\);/.test(planForm) && /if \(!touched\.current\) heldWhenOpened\.current = heldNow;/.test(planForm) && /useLeaveGuard\(planQuestion, "drawer"\);/.test(planForm));
  t('it does not lean on react-hook-form\'s isDirty, which this form\'s setValue calls do not move', !/isDirty/.test(planForm));
  t('a form nobody has touched, or that is still loading, is "as it opened" however late it was filled in', /const markTouched = \(\) => \{\s*if \(!stillLoading\) touched\.current = true;\s*\};/.test(planForm) && /onPointerDownCapture=\{markTouched\} onKeyDownCapture=\{markTouched\} onInputCapture=\{markTouched\} onChangeCapture=\{markTouched\}/.test(planForm));
  t('while the save is on its way nothing is asked, and a saved form closes itself', /&& !isPendingAddFeatures, !isEditing\)/.test(planForm) && /onSuccess: \(data\) => \{\s*setShowFeatures\(false\);\s*dispatch\(setCloseDrawer\(\)\);/.test(planForm));
  const manage = code('components/Company/ManageCompanyDrawer.tsx');
  t('the Manage drawer guards what is entered on its tabs', /useLeaveGuard\(\s*unsavedTabsQuestion\(\s*manageTabs\(\{ statusTarget, statusReason, planChoice, currentPlan: currentPlanUuid, seats, seatsOpened, planReason, days, date, validityReason, amount, reference, fundsReason \}\),/.test(manage) && /"drawer",\s*\);/.test(manage));
  t('a saved plan change leaves nothing unsaved behind it', /setPlanChoice\(null\);\s*setPlanReason\(""\);\s*setSeatsOpened\(seats\);/.test(manage));
  const bulk = code('components/Company/BulkManageDrawer.tsx');
  t('Manage selected guards its tabs and a run that is part-way through', /runningQuestion\(running\) \?\?\s*unsavedTabsQuestion\(\s*bulkTabs\(\[/.test(bulk) && (bulk.match(/markApplied\("(Status|Plan|Validity)"\)/g) || []).length === 3);
  const nav = code('components/Layout/PrivateLayout/LeftSidebar.tsx');
  t('a link in the navigation asks before it closes the drawer, and "no" stops the link', /const handleNavClick = \(event\) => \{[\s\S]{0,160}?if \(!mayLeave\(\)\) \{\s*event\.preventDefault\(\);\s*return;\s*\}\s*dispatch\(setCloseDrawer\(\)\);/.test(nav));
  const header = code('components/Layout/PrivateLayout/WorkspaceHeader.tsx');
  t('sign-out asks before anything is cleared', /const handleLogout = \(\) => \{\s*if \(!mayLeave\(\)\) return;/.test(header));
  t('and so does the way back to the organisations', /const handleBackToOrganizations = \(\) => \{\s*if \(!mayLeave\(\)\) return;/.test(header));
  const blocker = code('Widgets/SideDrawer/LeaveBlocker.tsx');
  t('one route blocker stops a change of page (the browser\'s Back, any other link) and asks the same question', /useBlocker\(leavesThePage\)/.test(blocker) && /currentLocation\.pathname !== nextLocation\.pathname && blocksLeaving\(\)/.test(blocker));
  t('"yes" closes the drawer and goes; "no" puts the page back', /if \(mayLeave\(\)\) \{\s*dispatch\(setCloseDrawer\(\)\);\s*blocker\.proceed\(\);\s*\} else \{\s*blocker\.reset\(\);/.test(blocker));
  t('it is mounted once, by the private layout', (code('components/Layout/PrivateLayout/PrivateLayout.tsx').match(/<LeaveBlocker \/>/g) || []).length === 1);
  const others = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(SRC, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (/\.(ts|tsx)$/.test(entry.name) && /useBlocker\(/.test(code(rel)) && rel !== path.join('Widgets', 'SideDrawer', 'LeaveBlocker.tsx')) others.push(rel);
    }
  };
  walk('.');
  t(`no screen brings a route blocker of its own - the router supports one (${others.join(', ') || 'none'})`, others.length === 0);
}

console.log('  --- a price that is not set is never $0.00 ---');
{
  t('a new plan starts with no monthly price in the box - 0 is a free plan and has to be typed', /monthly_cost: \{\s*original_price: "",/.test(code('components/Plans/constant.ts')));
  const form = code('components/Plans/AddPlanDrawer.tsx');
  t('a stored monthly price that is not set opens as an empty box, not as 0', /key === "monthly_cost" && \(item\?\.original_price === null \|\| item\?\.original_price === undefined \|\| item\?\.original_price === ""\) \? "" : toTwoDecimalNumber/.test(form));
  t('the preview under the price fields is worked out by lib/planForm', /pricePreview\(\{\s*monthly: monthlyCost\?\.original_price,/.test(form) && /fullYearWords\(monthlyCost\?\.original_price\)/.test(form));
  t('the prices dialog prints the list price as words when there is none', /cycle\.listText/.test(code('components/Plans/PlanPricesTable.tsx')) && !/money\(cycle\.list\)/.test(code('components/Plans/PlanPricesTable.tsx')));
}

console.log('  --- the lists leave the room to the rows ---');
{
  const plans = code('components/Plans/index.tsx');
  const addons = code('components/AddOns/index.tsx');
  t('the views, what the screen is, the totals and the buttons are one header line', /<header className="flex shrink-0 flex-wrap items-center[^"]*">\s*<div role="tablist"/.test(plans) && /<header className="flex shrink-0 flex-wrap items-center[^"]*">\s*<div role="tablist"/.test(addons));
  t('a filter\'s label is read out, not drawn above it', /<span className="sr-only">\{label\}<\/span>/.test(plans) && /<span className="sr-only">On sale<\/span>/.test(addons));
  /* Since 19-plans and 20-add-ons: a table from 1024 px, cards below it (as Companies). */
  t('a table from a tablet up, cards only on a phone', /<ul className="[^"]* lg:hidden" aria-label="Add-ons, in the order companies see them"/.test(addons) && /<table className="hidden [^"]*lg:table/.test(addons) && /<div className="flex flex-col gap-4 lg:hidden" data-testid="plan-cards">/.test(plans) && /<table className="hidden [^"]*lg:table/.test(plans));
  t('the plans are listed a product line at a time, the line said once', /groups\.map\(\(group\) => \(\s*<tbody key=\{group\.line\.key\}>/.test(plans) && /scope="colgroup"/.test(plans));
  /* Since 19-plans: one state cell (on sale, then the pricing page) and quiet tags under the name, in place of a row of badges; the add-ons line is PlanListParts' own. */
  const planParts = code('components/Plans/PlanListParts.tsx');
  t('a plan\'s badges are side by side, and its add-ons are one short line with the long one on hover', /<StateCell plan=\{plan\} \/>/.test(plans) && /<QuietTags plan=\{plan\} \/>/.test(plans) && /<AddonsCell plan=\{plan\} \/>/.test(plans) && /title=\{`Add-ons: \$\{plan\.addons\.text\}`\}/.test(planParts) && /plan\.addons\.short/.test(planParts));
  t('an add-on that does nothing says so in a badge, the sentence on hover', /<Badge tone="red" title=\{effect\.note \?\? undefined\}>\s*\{effect\.warning\}/.test(addons));
  t('the header row stays while the list scrolls in its own box', /<thead className="sticky top-0 z-10/.test(plans) && /<thead className="sticky top-0 z-10/.test(addons) && /lg:flex-1 lg:overflow-auto/.test(plans) && /lg:flex-1 lg:overflow-auto/.test(addons));
  const companies = code('components/Company/index.tsx');
  t('the companies list keeps the company\'s name, with Manage, in place when scrolled sideways', /mainClass: COMPANY_COLUMN_STAYS/.test(companies) && /md:\[&_td:nth-child\(3\)\]:sticky md:\[&_td:nth-child\(3\)\]:left-0/.test(companies) && /md:\[&_td:nth-child\(3\)\]:bg-white/.test(companies));
  const columns = companies.slice(companies.indexOf('const callColumns = ['));
  const headers = [...columns.matchAll(/\n    \{\s*header: ("[^"]*"|\()/g)].map((m) => m[1]);
  t(`and the company is still the third column (${headers.slice(0, 3).join(', ')})`, headers[2] === '"Company"');
}

console.log('  --- a form opens above the navigation ---');
{
  /* A drawer opened without `header: true` sits at z-31, under the navigation
     (z-35), which then covers the form's left edge wherever the navigation is
     on screen (1024px and wider). Every form of these screens opens above it,
     over a backdrop, and is never wider than the window. */
  const opens = (rel) => code(rel).split('setOpenDrawer(').slice(1).map((rest) => rest.slice(0, rest.search(/\n {4}\);|\n {6}\}\)\n/) + 1 || 900));
  for (const rel of ['components/Plans/index.tsx', 'components/AddOns/index.tsx', 'components/Company/index.tsx']) {
    const calls = opens(rel);
    t(`${rel}: every drawer it opens has the backdrop (${calls.length})`, calls.length > 0 && calls.every((call) => /header:\s*true/.test(call)));
  }
  t('the plan form and the add-on form are never wider than the window', /PLAN_DRAWER_WIDTH = "min\(calc\(100vw - 1rem\)/.test(code('components/Plans/index.tsx')) && /ADDON_DRAWER_WIDTH = "min\(calc\(100vw - 1rem\)/.test(code('components/AddOns/index.tsx')));
  t('nor are the three company drawers - Manage, Manage selected, Add company', (code('components/Company/index.tsx').match(/width: "min\(calc\(100vw - 1rem\)/g) || []).length === 3);
  t('the forms fill the drawer rather than measuring the window', !/100vh/.test(code('components/AddOns/UpsertAddOn.tsx')) && /className="flex h-full flex-col"/.test(code('components/Plans/AddPlanDrawer.tsx')));
  t('control: a drawer opened under the navigation would be caught', !/header:\s*true/.test('content: <Form />,\n      })'));
}

console.log('  --- the lists at laptop widths ---');
{
  for (const rel of ['components/Plans/index.tsx', 'components/AddOns/index.tsx']) {
    const list = code(rel);
    t(`${rel}: the name column and the Actions column stay in place when the table is scrolled sideways`, /sticky left-0 z-\[1\]/.test(list) && /sticky right-0 z-\[1\]/.test(list));
  }
  const menu = code('components/PlanPicker/RowMenu.tsx');
  t('a row menu follows its button on scroll and closes only when the button leaves the window', /addEventListener\("scroll"/.test(menu) && /preventScroll/.test(menu));
}

console.log('  --- one vocabulary ---');
{
  const state = code('lib/planState.ts');
  t('the words for a product line and a billing cycle are exported from one module', ['productLineWords', 'cycleWords', 'CYCLES', 'PRODUCT_LINES', 'lineLabel', 'cycleOf'].every((name) => new RegExp(`export const ${name}\\b`).test(state)));
  const mine = ['components/Plans/index.tsx', 'components/Plans/AddPlanDrawer.tsx', 'components/Plans/PricingPageView.tsx', 'components/Plans/PlanPricesTable.tsx', 'components/Plans/schema.ts', 'components/AddOns/index.tsx', 'components/AddOns/UpsertAddOn.tsx', 'components/AddOns/AddonsByPlan.tsx', 'components/Company/index.tsx', 'components/Company/constant.ts', 'components/Company/assign-did-number.tsx', 'components/Company/ManageCompanyDrawer.tsx', 'components/Company/BulkManageDrawer.tsx', 'lib/planChange.ts', 'lib/planForm.ts'];
  const other = mine.filter((rel) => /["'`>](Yearly|Quarterly|Half Yearly|Half-yearly|Sales dialer|AI agent)["'`<]/.test(code(rel)));
  t(`none of these ${mine.length} files prints a cycle or a line in other words (${other.join(', ') || 'none'})`, other.length === 0);
  t('control: "Yearly" as a label would be caught', /["'`>](Yearly|Quarterly)["'`<]/.test('label: "Yearly"'));
}

console.log('  --- the picker ---');
{
  const picker = code('components/PlanPicker/index.tsx');
  t('deactivated plans are left out until asked for', /useState\(showDeactivatedAtFirst\)/.test(picker) && /plan\.active \|\| showDeactivated \|\| mustList\(plan\)/.test(picker));
  t('one plan is chosen with radio buttons, which the keyboard already knows', /type="radio"/.test(picker) && /role=\{choosing \? "radiogroup" : "group"\}/.test(picker));
  t('it lays itself out by its own width', /@container/.test(picker));
  t('loading, empty, refused and failed are drawn by the shared states', /listStateFor\(/.test(picker));
}

console.log('  --- server and user text is rendered as text ---');
{
  const files = [];
  const walk = (dir) => {
    if (!exists(dir)) return;
    for (const entry of fs.readdirSync(path.join(SRC, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ['lib', 'components/PlanPicker', 'components/Plans', 'components/AddOns', 'components/ListState']) walk(dir);
  files.push('components/Company/ManageCompanyDrawer.tsx', 'components/Company/BulkManageDrawer.tsx');
  const sinks = files.filter((rel) => /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(/.test(code(rel)));
  t(`no raw HTML sink in the ${files.length} files of these screens`, sinks.length === 0);
  t('control: a sink would be caught', /dangerouslySetInnerHTML/.test('<div dangerouslySetInnerHTML={{ __html: name }} />'));
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
