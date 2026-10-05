/* The test cases, as data. Markup inside strings:
 *   **text**   a button, tab or menu entry
 *   [[text]]   what the screen says, word for word
 *   {{text}}   a command or a literal to type
 * A step is a string (the action), or [action, what you should see], or
 * [action, what you should see, 'o'] when the wording could not be confirmed
 * from the code and the tester is asked to observe and note it.
 * Flags: pay (real payment), fax (needs an outside fax), op (operator),
 * set (changes a setting for everyone). smoke: in the short run. opt: optional.
 *
 * `needs` is the line "Before this": what has to have happened first. A case that
 * needs something that is NOT LIVE YET says so there, beginning "Not live yet: needs"
 * and one of these short phrases: portal security; the number-ageing patch;
 * the second back-office API round; the back office install of 2 Oct evening.
 * Take the phrase off when the thing is live.
 *
 * No price, allowance or limit is written here as a fact: they are the provider's
 * settings in the back office. A case says "the notebook's price" (PS-01 has the
 * tester write them down). The figures the tester sets (5 pages and 3 pages in the
 * Money group) are the exception. No person, no company and no full phone number.
 *
 * A case's number is its name, not its place in the run: cases and groups added
 * later take the next free number and stand where they have to run.
 * MON-02 to MON-07 and MON-10 are named in page.js (the warning that the allowance
 * may still be lowered), and SET-01 in the browser test of this page: do not renumber them.
 */

export const groups = [
  {
    key: 'SET',
    title: 'Setup',
    intro: `Two sign-ins that stay open for the whole run: Admin A in one browser, User B in another (or in a private window). Round 3 of the fax work is live on this site: the server part since 2 October 2026, 14:31 UTC, and the portal since 15:34 UTC (SET-03 checks the server part). What is not live yet is said on the case itself, in the line "Before this", beginning "Not live yet"; SET-04 says how to tell.`,
  },
  {
    key: 'PS',
    title: 'Provider settings',
    intro: `Every fax figure the portal shows is a setting on one row of the back office: **Add-ons**, the row with {{fax}} in small print under its name. Each case changes one setting, looks at the portal, and puts the setting back. Keep the back office open in one tab and the portal, signed in as Admin A, in another. After a change, reload the portal page: the server reads its list of add-ons again once a minute, so a change shows at once or within a minute. The back office's Add-ons list and form were rebuilt on 2 October 2026; these cases use the wording installed that afternoon.`,
    warn: `These settings are shared. A price, the on-sale choice or the Active switch applies to every company on this site, and a plan's choice applies to every company on that plan. Finish each case to its last step so nothing is left changed.`,
  },
  {
    key: 'LIC',
    title: 'Licences on the Add-ons page',
    intro: `Signed in as Admin A, on **Admin settings → Billing → Add-ons**. Run after Provider settings, while the account still reads 1 held, 1 in use, 0 spare.`,
  },
  {
    key: 'ADD',
    title: 'Adding a fax line',
    intro: `A line always uses a licence, and adding a line is never itself a payment. With a spare licence nothing is paid. With none spare the same dialog sells one licence first and then adds the line.`,
  },
  {
    key: 'NUM',
    title: 'The line in Numbers',
    intro: `Signed in as Admin A, on **Admin settings → Numbers → All numbers**. The buttons at the end of a row are round icons; hover over one to read its name.`,
  },
  {
    key: 'PRM',
    title: 'Who may spend and release',
    intro: `Buying or stopping an add-on needs Billing → Change Plan, and so does changing the plan; releasing a number, or bringing one back, needs Virtual Number → Release. The account owner always passes. These cases need **Admin C**: an admin of the same company whose role holds Virtual Number → Buy and Assign Number and neither Virtual Number → Release nor Billing → Change Plan, and who is not the account owner. Run them here, while no licence is spare, so that nothing in them can succeed by accident.`,
    warn: `PRM-02 presses Pay with the card. The server should refuse before any money moves; if it does not, a real payment is taken and the case is a Fail.`,
  },
  {
    key: 'SND',
    title: 'Sending',
    intro: `User B sends from L2. Follow the page counts exactly: the Money group assumes L2 has used 3 pages when this group ends.`,
  },
  {
    key: 'MON',
    title: 'Money and the meter',
    intro: `A fax inside the line's included pages costs nothing. Pages beyond them are charged a page at a time from the company's balance, at the plan's fax rate (the rate card's figure, which the provider sets). To see that without sending a whole allowance of pages, MON-02 lowers the included pages for a few minutes and MON-10 puts them back. Wait until every fax from the Sending group reads Delivered or Failed before you start.`,
    warn: `MON-02 lowers the allowance for EVERY company on this site, not only the test company. While it is lowered, anybody's sixth page this month is charged and nobody can send a fax longer than 3 pages. Start this group only when you can run it straight through to MON-10, and do not stop for the day before MON-10 is a Pass.`,
  },
  {
    key: 'RCV',
    title: 'Receiving',
    intro: `Since round 3 the server tells the person a fax line belongs to the moment a fax arrives (a notice in the browser and an e-mail), and the page asks for the conversations at once. The list of conversations is also asked for again every 30 seconds while the Fax tab is showing, and whenever you come back to the window: that is the fallback, and what finds a fax if the notice never comes. Somebody outside the company has to send the faxes in.`,
  },
  {
    key: 'HIS',
    title: 'Fax history',
    intro: `Billing → Licences & resources → Fax ends with a card headed [[History]]: every fax in a range of days, one row each, newest first, as the server sent it. It is a record of what happened and nothing more: no document, no file name and no preview. Run it after the Receiving group, so there are faxes of every kind to find.`,
  },
  {
    key: 'COV',
    title: 'Cover page',
    intro: `**Add a cover page** in the composer puts a page in front of the attached PDF: who the fax is to and from, the date, a subject, a short note and the number of pages. It is made in the browser and becomes page 1 of the same PDF, so the carrier sees one document. It is a page like any other: it is counted in the pages sent, in the sentence about the line's allowance, and in the most pages one fax may carry (MON-07 checks the last). It is off unless somebody turns it on. Run this group after MON-10, so the allowance is back to its real figure; the first case sends a fax to the outside number.`,
  },
  {
    key: 'TWO',
    title: 'Doing things twice',
    intro: `Pressing **Send Fax** twice is in MON-05, and pressing **Add fax line** twice is in ADD-02.`,
  },
  {
    key: 'MOB',
    title: 'Phone and tablet',
    intro: `Check at phone width (about 390 px), at tablet width (768 px) and on a laptop. A real phone is best; a narrowed browser window will do. Nothing here needs a payment: close every dialog without paying.`,
  },
  {
    key: 'OUT',
    title: 'Sign-out, the end of a session, and notices',
    intro: `Signing out, what a browser keeps afterwards, what happens when a session ends under somebody, and the strip on Numbers that speaks about a purchase made the old way. OUT-01 is true of the site as it is. The rest are the portal security changes, which are on the branch this page was built from and are published with it: each says "Not live yet" until the portal has been published after 2 October 2026, 16:00 UTC. Nothing in this release makes a purchase strip any more; it is kept for the notes the old purchase left in people's browsers.`,
  },
  {
    key: 'REG',
    title: 'Nothing else broke',
    intro: `The parts of the product the fax work sat next to.`,
  },
  {
    key: 'CAL',
    title: 'Call numbers: price, release and Bring back',
    intro: `What a call number costs is the server's figure, and releasing one ends in one state: it is out of service at once and kept for a time (the server says how long), during which **Bring back** works. CAL-01 to CAL-04 use Call number X, the number REG-02 bought: write it in the notes. CAL-05 and CAL-06 are about the number a seat includes.`,
    warn: `Release only X. The nightly job that hands a released call number back to the carrier is switched off until the owner has checked it (see the known-gaps list), so releasing X is not final yet, and Bring back works.`,
  },
  {
    key: 'BO',
    title: 'Back office (super admin)',
    intro: `These cases are not in the portal. Open the back office, https://admin-695.mycountrymobile.com, signed in as a super admin, and check what the case says; where a case says so, look at the tenant's portal as Admin A afterwards. They only read, except BO-03, which moves the test company from plan to plan, and BO-04, which changes how one plan sells one add-on; both put back what they change. The screens are the ones installed on 2 October 2026 between 14:26 and 15:19 UTC. What a later install adds is in BO-08 to BO-10, which say "Not live yet".`,
    warn: `BO-03 changes the test company's plan at once, and the price its next renewal charges with it. BO-04 changes what every company on one plan is sold. Use the test company, and a plan with no company on it where the case says so, and finish each case to its last step.`,
  },
  {
    key: 'OPS',
    title: 'Operator checks',
    intro: `For somebody with a shell on the server and the carrier and Stripe dashboards. Each case says whether it only reads. The hand-made requests are sent with a signed-in person's token; none of them should create a payment in Stripe.`,
  },
  {
    key: 'SIG',
    title: 'Confirming the signature check is enforcing',
    intro: `The check on the carrier's signature is enforcing: it was switched on on 2 October 2026, after eight genuine events had verified. A forged carrier event is refused, so it cannot refund or charge a fax. This group confirms that it is still on and that the real carrier is not locked out by it. Run it last, after a fax has been received in the Receiving group.`,
    warn: `If genuine events are being refused (a received fax never appears, a sent fax stays on Sending… for ever), tell the operator at once: the carrier's key may have changed. Only the owner puts the mode back to observe.`,
  },
];

export const cases = [
  /* ------------------------------------------------------------ Setup */
  {
    id: 'SET-01', g: 'SET', title: 'The portal opens and names its build', as: 'Admin A', min: 1, smoke: true,
    steps: [
      `Open https://695.mycountrymobile.com and sign in as Admin A.`,
      [`Open **Dashboard**, **Inbox**, **Numbers** and **Billing** in turn.`, `Each page draws. No blank page and no red error.`],
      [`Stay on **Inbox** for 30 seconds.`, `Your numbers and conversations load, and you are not sent back to the sign-in page.`],
      [`Open **Billing → Licences & resources**, then the tab **Fax**, and scroll below the fax lines.`, `A card headed [[History]]. If it is not there the round-3 portal is not on this site: stop and tell the developer.`],
      [`In a new tab open https://695.mycountrymobile.com/version.json`, `A few lines of text that name the build (a commit id). Copy the id into "Build tested" in the notebook above.`, 'o'],
    ],
    expect: `Every page opens, you stay signed in, round 3's History card is there, and the build id is in the notebook.`,
    why: `Every result below is about one build; a result without it cannot be acted on.`,
  },
  {
    id: 'SET-02', g: 'SET', title: 'User B starts with no fax', as: 'User B', min: 2,
    steps: [
      `In a second browser (or a private window) sign in as User B. Keep it open for the whole run.`,
      [`Look at the navigation and at **Inbox**.`, `No **Fax** tab and nothing labelled [[Fax number]]. If User B's role cannot open Inbox at all, that is a pass too.`],
    ],
    expect: `User B has no way to reach fax before a line is added for them.`,
    why: `The Fax tab comes from having a line, so somebody without one must not see it.`,
  },
  {
    id: 'SET-03', g: 'SET', title: 'Round 3 is on the server', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Read-only: {{grep -c MCM_NUMBERS_ROUND3_V1 /var/www/prod/default-api/dist/routers/faxRoute.js}}`, `A number above 0: default-api carries the third-round patch.`],
      [`Read-only: {{grep -c x-fax-carrier /var/www/prod/sms-api/dist/src/index.js}} and {{grep -c 'fax/ledger' /var/www/prod/sms-api/dist/src/index.js}}`, `Each prints a number above 0: the SMS service carries the third-round module.`],
      [`Read-only: {{curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/ledger}}`, `{{401}}, not {{404}}.`],
    ],
    expect: `Both services carry round 3.`,
    why: `The page is deployed with the portal; if the server part were missing, the History, the notice and the release rules would fail for a reason that is not a bug in them.`,
  },
  {
    id: 'SET-04', g: 'SET', title: 'What is not live yet', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Portal security: no command. Open this page inside the portal, at **Admin settings → Fax test run**.`, `If the page you are reading there has a group named [[Back office (super admin)]], the portal on this site was built from the branch that holds the portal security changes, and the cases that say "Not live yet: needs portal security" can be run. If you are reading this page somewhere else, look at the site's own copy first.`],
      [`Read-only: {{grep -c MCM_NUMBER_AGEING_V1 /var/www/prod/default-api/dist/controllers/CronController.js}}`, `{{0}} on 2 October 2026: the number-ageing patch is not installed, and OPS-16 stays Not run. A number above 0: it is in.`],
      [`Read-only: {{grep -c MCM_BACK_OFFICE_API_V2 /var/www/prod/default-api/dist/middlewares/AdminMiddleware.js}}`, `{{0}} on 2 October 2026: the second back-office API round is not installed, and BO-10 stays Not run. A number above 0: it is in.`],
      [`Read-only: {{cat /var/www/admin-695/dist.installed-from}}`, `Three lines; the last begins {{installed=}} and gives the day and time (UTC) the back office was last installed. A time of 15:19 on 2 October 2026 is the afternoon's install: BO-08 and BO-09 stay Not run. A later one: they can be run.`],
    ],
    expect: `You know which of the cases marked "Not live yet" can be run today, and which stay Not run.`,
    why: `A case run against something that is not installed fails for a reason that is not a fault, and wastes the afternoon of whoever reads the report.`,
    needs: `Run it before the first case that says "Not live yet". A case that cannot be run for this reason is Not run, with the reason in its note, never Fail.`,
  },

  /* ------------------------------------------------ Provider settings */
  {
    id: 'PS-01', g: 'PS', title: 'The fax settings, written down', as: 'Back office, then Admin A', min: 4,
    steps: [
      [`Back office (https://admin-695.mycountrymobile.com): open **Add-ons** and find the row with {{fax}} in small print under its name.`, `Under [[Price]]: the monthly price, ending [[a number a month]], and under it the one-off fee, beginning [[plus]] and ending [[once]]. Under [[On sale]]: a badge [[On sale]]. Under [[On the plans]]: how the plans sell it, counted; a plan with no setting of its own is counted as [[at its own price]].`],
      [`Open the menu at the end of the row and choose **Edit**.`, `A panel headed [[Edit add-on]], with the sections [[Basics]], [[On sale]], [[What it brings]], [[On each plan]] and [[Advanced]].`],
      `Copy into the notebook above: [[Price, per month ($)]], [[One-off fee ($)]], [[Most a company may hold]] (an empty box is no limit), which answer is chosen under [[Bought from the Add-ons page]], and, under [[On each plan]], every plan whose choice is not **Add-on** with an empty [[Own price $]].`,
      [`Under [[What it brings]] read the two fax figures and copy them into the notebook: [[Pages included per line, per month]] and [[Most pages in one fax]].`, `Each is either **Not set** or **Set to** a number of pages. These are the allowance and the page limit that every later case speaks of.`],
      `Press **Cancel**.`,
      [`Portal, as Admin A: **Admin settings → Billing → Add-ons**. Find the fax card (named "Internet fax" unless it has been renamed) under [[Per number]].`, `The notebook's price, followed by [[per number a month]]; [[One-off fee]] with the notebook's fee; [[Pages included]]: the notebook's allowance, followed by [[a line, each month]]; [[Most pages in one fax]] and [[Most licences an account may hold]]: the notebook's figures (each of these two lines is there only if the back office has set the figure). No "$0.00", no "$NaN", no "Price not set".`],
    ],
    expect: `The portal shows exactly what the back office holds, and every setting is in the notebook.`,
    why: `Every price, allowance and limit in this run is the provider's setting, not a fact of the product. Each later case reads it from the notebook, and a changed setting is put back from it.`,
  },
  {
    id: 'PS-02', g: 'PS', title: 'A new price reaches the portal', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row, change **Price, per month ($)** to another figure (one dollar more than the notebook's will do) and press **Update add-on**.`, `The panel closes and the row shows the new price under [[Price]].`],
      [`Admin A: reload the Add-ons page.`, `The fax card shows the new price.`],
      [`Admin A: **Admin settings → People**, open any person's **More** menu and choose **Add a fax line**.`, `A dialog headed [[Add a fax line]]. [[Fax licence, a month]] shows the new price.`],
      `Press **Cancel**.`,
      [`Admin A: open **Billing → Plans & pricing** and find the fax row under [[Add-ons]].`, `The new price with [[a number a month]], and the one-off fee after [[plus]] and before [[once]]: the same price as the Add-ons card. Nothing on this page, or on the Plan page's list of add-ons, is typed into the portal; they print the server's list.`],
      [`Back office: put **Price, per month ($)** back to the figure in the notebook and press **Update add-on**.`, `The row shows the old price.`],
      [`Admin A: reload the Add-ons page.`, `The fax card shows the old price.`],
    ],
    expect: `The price on the card, in the dialog and on the two pricing pages follows the back office both ways, and ends where it started.`,
    why: `A customer must be quoted today's price, and the price is the provider's to change without a new release.`,
  },
  {
    id: 'PS-03', g: 'PS', title: 'Off sale stops new licences and lines, not what is held', as: 'Back office, then Admin A', min: 5, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row. Under [[Bought from the Add-ons page]] choose [[No - shown there, sold somewhere else]], type a sentence of your own in [[The sentence shown in place of a Buy button]] (for example: Fax is paused for a test.) and press **Update add-on**.`, `Under [[On sale]] the row's badge reads [[Not sold here]], with your sentence under it.`],
      [`Admin A: reload the Add-ons page.`, `The fax card is still there with its price and its [[Pages included]] line. The row [[On your plan: 1]] says your sentence and then [[What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period.]] It still has **Stop**, because the company holds a licence, and no **Buy licences**. The [[Fax lines]] row says your sentence and has no **Add a fax line**.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `The dialog shows your sentence in a yellow box. No [[Choose a number]], no price, and only **Close**.`],
      `Press **Close**.`,
      [`If Admin A owns the test fax line (ending 9495): open **Inbox → Fax**. (If not, skip this step and say so in the note.)`, `The line is still in [[Fax number]] and its conversations still open.`],
      [`Back office: choose [[Yes - it can be bought there]] again and press **Update add-on**.`, `The badge reads [[On sale]].`],
      [`Admin A: reload the Add-ons page.`, `**Buy licences** and **Add a fax line** are back.`],
    ],
    expect: `Off sale removes every way to buy a licence or add a line and shows the provider's own sentence, while the line that exists keeps working and the licence that is held can still be stopped.`,
    why: `The provider must be able to pause sales without cutting off customers who already pay. And a licence that renews must have a Stop: until round 3 the button was drawn only where the add-on could also be bought.`,
  },
  {
    id: 'PS-04', g: 'PS', title: 'Not sold on one plan', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row and scroll to [[On each plan]]. Find the test company's plan in the list (the box **Find a plan** narrows it).`, `Every plan is listed by product line, each with its badges and three choices: **Add-on**, **Included** and **Not sold**.`],
      [`Choose **Not sold** on that plan's row and press **Update add-on**.`, `Before saving the row says [[Changed - not saved yet.]] Afterwards the list counts one plan as [[not sold]] under [[On the plans]].`],
      [`Admin A: reload the Add-ons page.`, `The row [[On your plan: 1]] says [[Not available on your plan.]] and then [[What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period.]] It still has **Stop** and no **Buy licences**. The [[Fax lines]] row says [[Fax licences are not available on your plan.]] and has no **Add a fax line**.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `[[Fax licences are not available on your plan.]] Nothing to choose; only **Close**.`],
      `Press **Close**. Leave the plan's choice in place: the next cases read it and change it, and PS-11 removes it.`,
    ],
    expect: `A company on a plan that does not sell fax is told so and is offered nothing to buy, and what it already holds can still be stopped.`,
    why: `Which plans may have fax is the provider's decision, and it has to hold in every place a line can be added.`,
    needs: `Run PS-04, PS-08, PS-05, PS-09, PS-06, PS-10 and PS-11 together, in the order they appear: the plan's choice is removed in PS-11.`,
  },
  {
    id: 'PS-08', g: 'PS', title: 'A plan that does not sell fax: the plan comparison, and Stop', as: 'Admin A', min: 2,
    steps: [
      [`**Billing → Plan**. Under [[What each plan includes]] find the line [[Add-ons on each plan]], the fax row under it, and the column of your own plan.`, `A dash, with no price, although the add-on has one. Hover over the dash, or move to it with the keyboard: [[Not available on this plan.]] A price or the word [[Included]] in that cell is a Fail.`],
      [`**Billing → Add-ons**: press **Stop** on the fax card and read the question.`, `A question headed [[Stop Internet fax?]] (with the card's own name): [[1 at $… a number a month stays on your plan until the end of the current plan period and is not charged again after it. Nothing is refunded for the time left.]] The price in it is the one the licence was bought at (the existing line's licence reads [[$0]]), not today's price.`],
      [`Press **Keep it**.`, `The question closes and nothing changes.`],
    ],
    expect: `The comparison says the plan does not sell fax, without a price, and a licence that is held can be stopped on a plan that no longer sells it.`,
    why: `A licence that renews with the plan and cannot be stopped is a charge the customer has no way out of.`,
    needs: `Follows PS-04, with the plan still set to **Not sold**.`,
  },
  {
    id: 'PS-05', g: 'PS', title: 'A plan with a price of its own', as: 'Back office, then Admin A', min: 3, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row. On the test company's plan choose **Add-on**, type a price of your own in [[Own price $]] (one that differs from the notebook's price) and press **Update add-on**.`, `Saved. Under [[On the plans]] the list counts one plan as [[own price]].`],
      [`Admin A: reload the Add-ons page.`, `The fax card shows the plan's own price, not the price in the notebook.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `[[Fax licence, a month]] shows the plan's own price.`],
      `Press **Cancel**.`,
    ],
    expect: `The plan's own price replaces the add-on's price everywhere the price is shown.`,
    why: `What the card shows is what the purchase charges; two prices for one thing end in a refund.`,
    needs: `Follows PS-08.`,
  },
  {
    id: 'PS-09', g: 'PS', title: 'The plan\'s own price in the plan comparison', as: 'Admin A', min: 1,
    steps: [
      [`Reload **Billing → Plan** and find the fax row under [[Add-ons on each plan]], in the column of your own plan.`, `The plan's own price from PS-05, written as [[$… a number a month]], and under it the one-off fee as [[plus $… once]]. The add-on's own price in your column, where the plan has one of its own, is a Fail.`],
      [`Read the other plans' columns on the same row.`, `Each reads as that plan is sold fax: [[Included]]; a price; [[Price not set]] where it is sold and no price is set; [[Sold separately]] for an add-on that is bought somewhere other than the Add-ons page; or a dash. Write down what each column says.`, 'o'],
    ],
    expect: `Each plan's column says how that plan is sold fax, in the screen's own money.`,
    why: `Until round 3 the comparison printed the word "Add-on" from a list typed into the portal, the same on every plan.`,
    needs: `Follows PS-05, with the plan's own price still set.`,
  },
  {
    id: 'PS-06', g: 'PS', title: 'Free on a plan', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row, choose **Included** on the test company's plan and press **Update add-on**.`, `Under [[On the plans]] the list counts one plan as [[included]].`],
      [`Admin A: reload the Add-ons page.`, `In place of a price the fax card says [[Included with your plan]]. [[How it is charged]] says [[Included with your plan.]] There is no [[One-off fee]] line. Beside the buttons: [[Included with your plan, so adding it costs nothing.]]`],
      [`Press **Buy licences**.`, `A dialog saying [[Included with your plan. Nothing is charged today, and nothing is added to your bill.]] A button **Add it to your plan** and no card form.`],
      `Close the dialog with the cross. Do not press **Add it to your plan**: it would add a licence.`,
      [`**People** → a **More** menu → **Add a fax line**.`, `[[Fax licence, a month]] reads [[No charge on your plan]]; [[One-off fee]] reads [[None]].`],
      `Press **Cancel**. Leave the plan set to **Included**: PS-10 reads it and PS-11 removes it.`,
    ],
    expect: `A plan that includes fax says so in words and asks for no card.`,
    why: `"$0.00" printed as a price is an offer somebody will hold us to; free must be said as free, and only where it is.`,
    needs: `Follows PS-09. If you stop before PS-11 the test company's plan stays free.`,
  },
  {
    id: 'PS-10', g: 'PS', title: 'Included: the comparison, Stop, the licence line and the next bill', as: 'Admin A', min: 3,
    steps: [
      [`**Billing → Plan**, the fax row under [[Add-ons on each plan]], your plan's column.`, `[[Included]], with no price and no [[plus … once]]. A price there is a Fail.`],
      [`**Billing → Add-ons**: press **Stop** on the fax card, read the question, then press **Keep it**.`, `[[Stop Internet fax?]] and [[1, included with your plan stays on your plan until the end of the current plan period and is not charged again after it. Nothing is refunded for the time left.]] No price in the question, whatever price the licence was bought at.`],
      [`**Billing → Licences & resources**, tab **Licences**.`, `Under the plan seats the fax licence reads [[1 × Included with your plan — not charged while you are on it]] and, in the last column, [[Included]]: not a quantity times a price, and not an amount. [[Add-ons, a month]] leaves it out.`],
      [`**Billing → Plan**, the card [[Next Billing]], the line for the fax licence.`, `[[1 × Internet fax]], under it [[Included with your plan]], and on the right [[No charge]]. No "$" on that line.`],
    ],
    expect: `Everywhere the licence is shown while the plan includes it, it is shown as included and never as a price.`,
    why: `The renewal charges nothing for a licence the plan includes, whatever price its row carries; a price on any of these screens would be a charge that never comes.`,
    needs: `Follows PS-06, with the plan still set to **Included**.`,
  },
  {
    id: 'PS-11', g: 'PS', title: 'Put the plan back to normal', as: 'Back office, then Admin A', min: 2, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row. On the test company's plan choose **Add-on**, empty the box [[Own price $]] and press **Update add-on**.`, `Under [[On the plans]] that plan is no longer counted as included, own price or not sold: it is sold at the add-on's own price again, as in the notebook.`],
      [`Admin A: reload the Add-ons page.`, `The price and the one-off fee are back to the notebook's figures, and **Buy licences** and **Add a fax line** are offered.`],
    ],
    expect: `The plan has no setting of its own any more, and the portal is back to PS-01.`,
    why: `A choice left on the test company's plan would change what every company on that plan is sold.`,
    needs: `Always run this if PS-04 was started, whatever happened in between.`,
  },
  {
    id: 'PS-12', g: 'PS', title: 'The public pricing page says how each plan sells each add-on', as: 'Nobody (a private window)', min: 2,
    steps: [
      [`In a private window, not signed in, open https://695.mycountrymobile.com/pricing. Open the product tab of the test company's plan and press **Compare features**.`, `A comparison table with a column for each plan.`],
      [`At the foot of the table find the section [[Add-ons]].`, `A row for each add-on the back office lists. Where a plan includes it: [[Included]]. Where a plan sells it: its price, ending [[a month]], and under it the one-off fee as [[plus … once]]. Where it does not: a dash that explains itself on hover or from the keyboard ([[Not available on this plan.]]), with no price. No tick on any add-on row, and no cell that says only "Add-on".`],
      [`Compare the fax row with the Add-ons list in the back office.`, `Each plan's cell agrees with what the back office holds for that plan. A change made in the back office shows here at once.`],
    ],
    expect: `Somebody who is not a customer yet reads, plan by plan, what can be added and what it costs, from the same list the back office edits.`,
    why: `The page used to print a list of add-ons typed into the portal, the same on every plan and at nobody's price.`,
  },
  {
    id: 'PS-07', g: 'PS', title: 'Deactivate hides fax from sale, Activate brings it back', as: 'Back office, then Admin A', min: 5, flags: ['set'],
    steps: [
      [`Back office: the menu at the end of the fax row → **Deactivate**.`, `A question headed [[Deactivate "Internet fax"?]] (with the add-on's own name) that says what it does to every company's Add-ons page, to companies that hold it ([[They keep it, and go on being charged for it at each renewal.]]) and to its settings.`],
      [`Press **Deactivate**.`, `The badge under [[On sale]] reads [[Deactivated]].`],
      [`Admin A: reload the Add-ons page (it can take up to a minute to follow).`, `There is no fax card among the cards. Below them a heading [[On your plan, and no longer on offer]] and [[These are not sold any more, so they have no card above. What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period.]] Under it a card with the licence's name, a line for what the company holds (the existing line's licence reads [[1 at $0 a number a month]]), [[Renews with your plan.]] and **Stop**. Nothing is offered for sale there: no **Buy licences** and no **Add a fax line**. That heading missing while the company holds a licence is a Fail.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `A sentence saying fax licences are not on sale (the built-in one is [[Fax licences are not on sale.]]; you see your own sentence from PS-03 instead if the back office kept it). Nothing to choose; only **Close**.`, 'o'],
      `Press **Close**.`,
      [`Back office: the menu at the end of the fax row → **Activate**, then **Activate** in the question.`, `The badge reads [[On sale]].`],
      [`Admin A: reload the Add-ons page.`, `The fax card is back, the heading [[On your plan, and no longer on offer]] is gone, and every figure is what it was in PS-01.`],
    ],
    expect: `A deactivated add-on is off sale completely, what is held is still listed with a way to stop it, and activating it restores every figure.`,
    why: `The Active switch is the provider's off switch for the whole product. A licence that goes on renewing must stay visible, and stoppable, after its card has gone.`,
  },

  /* ------------------------------------------------------- Licences */
  {
    id: 'LIC-01', g: 'LIC', title: 'The Add-ons page and the fax card', as: 'Admin A', min: 2, smoke: true,
    steps: [
      [`Open **Admin settings → Billing → Add-ons**.`, `The page is headed [[Add-ons]]. The first card is [[What this page can and cannot tell you]] and says how many add-ons [[are on your plan already]]. The cards below are grouped under [[Per user licence]], [[Per number]] and [[For the whole account]].`],
      [`Read the fax card.`, `A badge [[On your plan]]. [[What it saves you]]: [[Replaces a physical fax line.]] [[How it is charged]]: [[Charged per number, each month.]] [[One-off fee]]: [[Charged once for each one, when it is bought.]] [[Fax licences]]: [[1 held · 1 in use · 0 spare]]. A row [[On your plan: 1]] with **Stop** and **Buy licences**. A row [[Fax lines]]: [[All your fax licences are in use. Adding this line buys another.]] with **Add a fax line**.`],
      [`Press **How it works** on the fax card.`, `Three sentences: a fax line is its own number and belongs to one person; a licence is used when a line is added and is billed whether or not it is in use; each line has its own pages each month.`],
      [`Press **Hide detail**.`, `The three sentences close.`],
    ],
    expect: `The card states the price, the fee, the three counts and what a licence is, with no figure missing or shown as zero.`,
    why: `This card is where a customer decides to buy, so everything on it has to be true of their account.`,
  },
  {
    id: 'LIC-02', g: 'LIC', title: 'A licence that is in use cannot be stopped', as: 'Admin A', min: 1, smoke: true,
    steps: [
      [`Check the fax card reads [[1 held · 1 in use · 0 spare]], then press **Stop**.`, `A question headed [[Stop Internet fax?]]`],
      [`Press **Keep it**.`, `The question closes and nothing changes.`],
      [`Press **Stop** again, then **Stop at the end of the period**.`, `A red message [[Release a fax line first.]] The card still reads [[1 held · 1 in use · 0 spare]] and nothing says [[Stopping:]].`],
    ],
    expect: `The only licence, with a line using it, cannot be stopped.`,
    why: `Stopping a licence under a working line would leave a line that nobody pays for.`,
    needs: `Run before LIC-04, while no licence is spare.`,
  },
  {
    id: 'LIC-03', g: 'LIC', title: 'The price before you pay', as: 'Admin A', min: 2, smoke: true,
    steps: [
      [`Press **Buy licences** on the fax card.`, `A dialog headed [[Add Internet fax]]. [[How many?]] starts at 1. Under it: [[Up to …. Charged per number.]], the figure being the most the account may hold (the notebook's limit) less what it holds already. With no limit set the line is only [[Charged per number.]]`],
      [`Read the price table.`, `[[1 × Internet fax, rest of this period]] with the days left and the monthly price under it; [[Registration, 1 number]] with [[One-off, charged in full]], which is the one-off fee; a Tax line; [[Total today]]; [[Then, each month]] with [[Added to the plan bill from the next period, before tax]].`],
      [`Check the first line by hand: the monthly price ÷ the days in the period × the days left, to the cent.`, `It agrees. (To see the sum: a price of $12.00 with 10 of 30 days left would come to $4.00. Use the price and the days on your screen. A part-period that comes to under 51 cents is charged as 51 cents, the least a card can be charged.)`],
      [`Look at the Tax line.`, `Either a percentage and an amount, or the word Tax with no amount and a short note. Write down which, and the amount, in the note.`, 'o'],
      [`Press **+** once.`, `Every amount doubles: [[2 × …]] and [[Registration, 2 numbers]].`],
      [`Press **−** once.`, `Back to one licence, as before.`],
      `Leave the dialog open if you are going straight on to LIC-04. Otherwise close it with the cross.`,
    ],
    expect: `The dialog shows what will be taken today, part by part, and the sum is right to the cent.`,
    why: `The customer agrees to this table; the card must be charged exactly its last-but-one line.`,
  },
  {
    id: 'LIC-04', g: 'LIC', title: 'Buy one licence', as: 'Admin A', min: 2, smoke: true, flags: ['pay'],
    steps: [
      `In the **Buy licences** dialog, with [[How many?]] at 1, choose or enter the card. Use a card that does not ask for 3-D Secure.`,
      `Write the [[Total today]] amount in this case's note.`,
      [`Press **Pay $…** once (the button carries the total).`, `A green message [[Payment completed successfully]]. The dialog closes. No 3-D Secure window.`],
      [`Read the fax card.`, `[[2 held · 1 in use · 1 spare]]. [[On your plan: 2]]. The [[Fax lines]] row now says [[1 fax licence spare. This uses it — nothing extra to buy.]]`],
    ],
    expect: `One payment, and the licence is on the account at once: 2 held, 1 spare.`,
    why: `This site cannot hear about payments that complete later, so the licence has to be recorded in the same moment the card is charged.`,
    caution: `If the message ends "…will appear on your account shortly", or the card still reads 1 held after a reload, record Fail and do NOT pay again. If a 3-D Secure window opens, close it, record Blocked and use another card.`,
  },
  {
    id: 'LIC-05', g: 'LIC', title: 'Where the licences show on Billing', as: 'Admin A', min: 2,
    steps: [
      [`Open **Billing → Licences & resources**, tab **Licences**.`, `Under the plan seats, one line for each fax licence purchase still running: the add-on's name, under it its quantity and the price it was bought at (the existing line's licence was given at no charge and reads [[1 × $0 a number a month]]; the new one reads the same way with the price you paid), in the last column its amount for a month, and a line [[Add-ons, a month]] that adds the amounts. The amount is a figure, not the word [[Included]]: that word is only for a licence the plan includes (PS-10).`],
      [`Open the tab **Fax**.`, `A card [[Fax lines]] with [[Period]] and this month's name. [[Fax licences]]: [[2 held · 1 in use · 1 spare]]. [[Pages included]]: the notebook's allowance, followed by [[a line, each month]]. One line for the test fax line (ending 9495) with its owner's name and [[… of … included pages used]], the second figure being the allowance. At the foot: [[Received faxes cost nothing and are not counted.]]`],
    ],
    expect: `Billing shows each purchase at the price it was bought at, and the same three counts as the Add-ons card.`,
    why: `The bill and the catalogue have to tell one story about what is held.`,
    needs: `LIC-04 passed.`,
  },
  {
    id: 'LIC-07', g: 'LIC', title: 'The next bill: the plan, each add-on held, and the total', as: 'Admin A', min: 3,
    steps: [
      [`**Admin settings → Billing → Plan**; read the card [[Next Billing]].`, `A figure with [[for the next month, before tax]] beside it ([[for the next year, before tax]] on a yearly plan) and [[Auto-renews on]] a date. Under it [[Next bill, before tax :]] and a table: the plan, a line for each add-on the company holds, and [[Total, before tax]]. No line beginning [[Next billing charges for]] and no sum written "$… X … = $…": either means the portal was not sent the server's next bill, which is a Fail.`],
      [`Read the plan line.`, `The plan's name, under it the seats the next renewal charges for ([[… seats]]), and on the right the plan's amount before tax. It is the server's figure: a company on a discount sees what it pays, not the list price times the seats.`],
      [`Read the add-on lines (after LIC-04 the company holds two fax licences).`, `One line for each licence purchase still running: [[1 × Internet fax]], under it the price of one followed by [[each]], and its amount on the right. The existing line's licence, held at no charge, reads [[No charge]] on the right, has no "$" on its line, and is not called [[Included with your plan]]: the plan does not include it, the company holds it at no charge.`],
      [`Add the plan's amount and the add-ons' amounts by hand, and compare the sum with [[Total, before tax]] and with the figure at the top of the card.`, `All three agree. The portal adds nothing up itself, so a total that is not that sum is a Fail: tell the operator.`],
    ],
    expect: `The card prints the bill the next renewal will charge, part by part, before tax, and the parts add up to the total.`,
    why: `Billing used to make a "next bill" itself: the list price of a seat times the seats, which left out a discount and every add-on.`,
    caution: `A part the server cannot work out reads [[Not available yet]], on its own line and, with it, on the total and at the top of the card; it is never "$0.00". If you see that, write down which part and tell the operator. A company on a six-month plan is the one known exception to "what it pays": see the known-gaps list.`,
    needs: `LIC-04 passed (two licences held).`,
  },
  {
    id: 'LIC-08', g: 'LIC', title: 'The same bill on the Summary and beside the seats', as: 'Admin A', min: 2,
    steps: [
      [`**Billing → Summary**, tab **Current billing**. If it says [[Example only.]], press **Show my real billing**.`, `[[Next bill estimate]] shows the total of LIC-07, and under it [[Plan $… · add-ons $… · before tax]]. Below the figures a table [[Next bill]] with the column [[Amount, before tax]] and the same lines as on the Plan page. No sentence saying that the estimate does not include the add-ons.`],
      [`**Billing → Licences & resources**, tab **Licences**, the panel under the table: [[Seats you pay for next]].`, `The number of seats and, beside it, the plan's amount from LIC-07 in the form [[($…/month, before tax)]] ([[/year]] on a yearly plan). Another amount there is a Fail.`],
    ],
    expect: `Every screen that speaks of the next bill gives the server's figures, and they agree with each other.`,
    why: `Three screens each used to work the next bill out their own way; a customer comparing them found three answers.`,
    needs: `LIC-07 passed.`,
  },
  {
    id: 'LIC-09', g: 'LIC', title: 'A pending cancellation shows no bill, and is revoked', as: 'Admin A', min: 3, opt: true,
    steps: [
      [`**Billing → Plan** → **Cancel Subscription** and, in the dialog [[Confirm Cancellation]], **Confirm**.`, `The card [[Next Billing]] is gone and the page says [[A cancellation request is active, with cancellation set for]] the date, and [[Revoke to continue your subscription]], with **Revoke Request**.`],
      [`**Billing → Summary**, tab **Current billing**.`, `[[Next bill estimate]] reads [[No further bill]] and under it [[A cancellation is pending, so nothing will be charged when this period ends.]] Neither screen says "$0": a bill printed as "$0.00" is a Fail.`],
      [`Back on **Billing → Plan** press **Revoke Request** and, at [[Are you sure, you want to revoke your plan cancellation request?]], **Confirm**. Reload the page.`, `The cancellation request is gone and [[Next Billing]] is back with the figures of LIC-07. If the card stays missing, tell the operator before anything else.`],
    ],
    expect: `While a cancellation waits, no screen prints a bill of nothing as if it were a price, and revoking it brings the next bill back.`,
    why: `The server then sends a bill of zeros, and a bare "$0.00" would read as what the plan costs.`,
    caution: `This asks for a real cancellation of the test company's plan and takes it back in the last step. Do not run it in the last days of a plan period, and do not stop before the last step is done.`,
    needs: `LIC-07 passed. Leave as Not run if you would rather not ask for a cancellation.`,
  },
  {
    id: 'LIC-06', g: 'LIC', title: 'A plan with no fax rates', as: 'An admin of a company on a plan with no fax rate card', min: 3, opt: true, flags: ['fax'],
    steps: [
      [`**Billing → Add-ons**: read the fax card.`, `[[Fax is not available on your plan yet.]], in the row [[On your plan: …]] (in [[Add to your plan]] if the company holds no licence) and again in the row [[Fax lines]]. No **Buy licences** and no **Add a fax line**. A company that holds licences still has **Stop**, and under the sentence: [[What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period.]]`],
      [`**People** → a **More** menu → **Add a fax line**.`, `The same sentence in a yellow box. Nothing to choose; only **Close**.`],
      [`**Billing → Plan**, the fax row under [[Add-ons on each plan]], your plan's column.`, `A dash with no price. Hover over it, or move to it with the keyboard: [[Not available on this plan. Fax is not available on your plan yet.]] A price or the word [[Included]] there is a Fail. A plan that has a fax rate card reads, in its own column, as that plan sells fax.`],
      [`If the company has a fax line: **Inbox → Fax → New → Send New Fax**, attach the 1-page PDF, put the outside fax number in [[To:]] and press **Send Fax**.`, `A message: [[Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected.]] The panel stays open with the file still attached. Nothing is charged and no fax appears in the conversation.`],
      `From the outside fax, send a fax to that line.`,
      [`Look at the line's conversations.`, `The fax arrived: faxes you receive are not affected.`],
    ],
    expect: `A plan with no fax rates is not sold fax, and a send from it is refused in words that say what is missing and what still works.`,
    why: `With no rate card there is nothing to price a page by; selling the plan a licence would sell something that cannot be used.`,
    needs: `Needs a company on a plan with no fax rate card. The back office will not save a plan without one, so only an older plan has none: the back office's Plans list marks such a plan [[No fax rate card]] (BO-01). Leave as Not run if there is none.`,
  },

  /* ---------------------------------------------------- Adding a line */
  {
    id: 'ADD-01', g: 'ADD', title: 'The dialog when a licence is spare', as: 'Admin A', min: 3,
    steps: [
      [`**Admin settings → People** → User B's **More** menu → **Add a fax line**.`, `A dialog [[Add a fax line]]: [[A fax line is its own number, for fax only. User B keeps the number they already have — this is a second one.]] A tinted box: [[1 fax licence spare. This uses it — nothing extra to buy.]] No price and no "$" anywhere.`],
      [`Look at the rest of the dialog.`, `[[United States]] with [[Local]] beside it, and no way to choose another country or type. [[Area code — optional]] with [[Leave it blank to see what is free anywhere in the US.]] Under [[Choose a number]], up to twelve numbers, all starting +1.`],
      [`Type an area code that has no fax numbers free (try 999).`, `[[No fax numbers are free in area code 999 right now. Try another, or clear it.]]`],
      [`Clear the area code.`, `The list of numbers comes back.`],
      [`Click one number.`, `The number is highlighted and **Add fax line** can be pressed.`],
      `Leave the dialog open for ADD-02, or press **Cancel**.`,
    ],
    expect: `With a licence spare the dialog says so, shows no price, and offers United States local numbers only.`,
    why: `Somebody who already owns a licence must never be asked for a card.`,
    needs: `LIC-04 passed (one licence spare).`,
  },
  {
    id: 'ADD-02', g: 'ADD', title: 'Add the line with the spare licence: no payment', as: 'Admin A', min: 2, smoke: true,
    steps: [
      `If the dialog is not open: **People** → User B's **More** menu → **Add a fax line**, then click one number.`,
      `Write the chosen number in the notebook as L2.`,
      [`Press **Add fax line** (press it twice quickly if you like).`, `The button turns into a spinner. Then a green message: [[L2 is now User B's fax line.]] The dialog closes. No card was asked for.`],
      [`Open **Billing → Add-ons** and read the fax card.`, `[[2 held · 2 in use · 0 spare]]. [[Fax lines]]: [[All your fax licences are in use. Adding this line buys another.]]`],
      [`Open **Numbers → All numbers**.`, `L2 is in the table once, with a [[FAX]] badge. One line was added, not two.`],
      [`Open **Directory → People** and look at User B's caller ID. (The People list under Admin settings has no caller ID column.)`, `Whatever it was before: a voice number, or none. It is not L2.`, 'o'],
    ],
    expect: `The line exists, it is User B's, the spare licence is now in use, and nothing was paid.`,
    why: `Adding a line on a licence already paid for must cost nothing and must not change the person's phone identity.`,
    needs: `LIC-04 passed (one licence spare).`,
  },
  {
    id: 'ADD-03', g: 'ADD', title: 'With no licence spare, the price comes first', as: 'Admin A', min: 3,
    steps: [
      [`**Numbers → All numbers** → **Add fax line**.`, `The same dialog, saying [[It belongs to one person, and their faxes arrive in their Inbox.]] A box: [[All your fax licences are in use. Adding this line buys another.]] with [[Fax licence, a month]] (the price), [[One-off fee]] (the fee) and [[Due today, before tax]] with the days left in the period: the part of the monthly price that is left, plus the one-off fee. A list [[Who is the line for?]]`],
      `Choose Admin A in [[Who is the line for?]]`,
      `Click one number and write it in the notebook as L3.`,
      [`Press **Continue to payment**.`, `[[One fax licence, for L3 — Admin A's fax line. The number is added as soon as the licence is on the account; adding it costs nothing more.]] A price table like the one in LIC-03, for one licence.`],
      [`Press **Back**.`, `The list of numbers again. Nothing has been bought.`],
    ],
    expect: `Before any card is asked for, the dialog says a licence will be bought, what it costs a month and what is due today.`,
    why: `Nobody should find out at the payment form that adding a line costs money.`,
    needs: `ADD-02 passed (no licence spare).`,
  },
  {
    id: 'ADD-04', g: 'ADD', title: 'Buy a licence and add the line in one go', as: 'Admin A', min: 3, flags: ['pay'],
    steps: [
      `In the dialog from ADD-03 (Admin A chosen, L3 clicked) press **Continue to payment**.`,
      `Choose or enter the card, and write [[Total today]] in this case's note.`,
      [`Press **Pay $…** once.`, `Briefly [[Waiting for the fax licence to show on the account. This usually takes a few seconds.]], then a green message: [[L3 is now Admin A's fax line.]] The dialog closes.`],
      [`Open **Numbers → All numbers**.`, `L2 and L3 are in the table with a [[FAX]] badge. No strip above the table saying "Setting up" or "Not confirmed".`],
      [`Open **Billing → Add-ons** and read the fax card.`, `[[3 held · 3 in use · 0 spare]].`],
    ],
    expect: `One payment buys one licence, and the line is added on it without a second step.`,
    why: `The old purchase could charge a card and deliver nothing; here the money always buys something the customer can see.`,
    caution: `If a yellow box says the licence "has not appeared on the account yet": record Fail, do NOT pay again, and press **Check again** after a minute. If the yellow notice says the licence "is paid for and is spare" and L3 could not be added, that is not a failure of the payment: choose another number (nothing more is charged) and say so in the note.`,
    needs: `ADD-03 passed.`,
  },
  {
    id: 'ADD-05', g: 'ADD', title: 'The most licences an account may hold', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      [`Back office: **Add-ons** → the fax row's menu → **Edit** → set **Most a company may hold** to 3 and press **Update add-on**. (If the account holds a number other than 3, use that number.)`, `Saved.`],
      [`Admin A: reload the Add-ons page.`, `[[Most licences an account may hold]]: [[3]]. Beside [[On your plan: 3]]: [[This account already holds as many fax licences as it may.]] No **Buy licences**. [[Fax lines]]: [[Every fax licence is in use, and this account already holds the most it may: 3. Release a fax line to free a licence.]] No **Add a fax line**.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `The same sentence in a yellow box. Nothing to choose and nothing to pay; only **Close**.`],
      `Press **Close**.`,
      [`Back office: put **Most a company may hold** back to what the notebook holds (an empty box, if it was empty) and press **Update add-on**.`, `Saved.`],
      [`Admin A: reload the Add-ons page.`, `**Buy licences** is offered again and [[Most licences an account may hold]] reads the notebook's figure.`],
    ],
    expect: `At the limit nothing more is sold and the screen says why; the limit is back afterwards.`,
    why: `A purchase that must be refused should never reach the card form.`,
    needs: `ADD-04 passed (3 held, 3 in use).`,
  },
  {
    id: 'ADD-06', g: 'ADD', title: 'On a trial', as: 'An admin of a company on a trial', min: 3, opt: true,
    steps: [
      [`**People** → a **More** menu → **Add a fax line**. If numbers are offered, choose one and press the button.`, `Either the dialog offers nothing and says why, or a red message: [[Buying numbers isn’t available on a trial. Upgrade your plan to add numbers.]] Nothing is held, bought or added.`, 'o'],
      [`**Billing → Add-ons** → **Buy licences**.`, `A dialog whose price box says [[Add-ons can be bought once the trial has been upgraded to a paid plan.]] and has no **Pay** button.`],
    ],
    expect: `A trial company cannot add a fax line or buy a licence, and is told to upgrade.`,
    why: `A trial has no paid period to bill a licence against.`,
    needs: `Needs a company on a trial. Leave as Not run if you have none.`,
  },
  {
    id: 'ADD-07', g: 'ADD', title: 'An ordinary user cannot add a line', as: 'User B', min: 2,
    steps: [
      [`As User B look for a way to add a fax line: the **People** row menus, **Numbers**, and the fax card on **Billing → Add-ons**.`, `None of them offers **Add a fax line** or **Add fax line**. If User B's role cannot open these pages at all, that is a pass too.`],
    ],
    expect: `Only somebody who may both buy and assign numbers is offered the button.`,
    why: `Adding a line can spend the company's money and takes a number from the carrier.`,
  },
  {
    id: 'ADD-08', g: 'ADD', title: 'Add number is unchanged', as: 'Admin A', min: 1,
    steps: [
      [`**Numbers → All numbers** → **Add number**.`, `The ordinary number order. It asks nothing about fax.`],
      `Close it without buying.`,
    ],
    expect: `Buying a voice number works as it always did and does not mention fax.`,
    why: `Fax moved to its own button; the old path must not still sell it.`,
  },

  /* ------------------------------------------------ The line in Numbers */
  {
    id: 'NUM-01', g: 'NUM', title: 'What a fax row shows', as: 'Admin A', min: 1, smoke: true,
    steps: [
      [`On **Numbers → All numbers** find L2's row.`, `A [[FAX]] badge beside the number and no [[Not routed]] badge. Label [[Fax DID]]. Assigned to: User B. Forwarded to: [[Faxes go to User B's Inbox]]. Type [[Local]]. Features [[Fax]].`],
      [`Hover over the round buttons at the end of L2's row.`, `Exactly three: **Reassign fax line**, **Edit Label**, **Release Number**. None of Assign Number, Swap Number, Remove Assignment, Set Forwarding, Update Forwarding, Remove Forwarding or Make main number.`],
      [`Look at a voice number that has no forwarding, if there is one.`, `It still carries [[Not routed]]: that badge has only gone from fax lines.`],
    ],
    expect: `A fax row says whose Inbox its faxes reach and offers only the three actions that make sense for it.`,
    why: `A fax line takes no calls; call actions on it would write call handling onto a number that never rings.`,
    needs: `ADD-02 passed (L2 exists).`,
  },
  {
    id: 'NUM-02', g: 'NUM', title: 'Rename the line', as: 'Admin A', min: 1,
    steps: [
      [`L2 → **Edit Label**, type Accounts fax, press **Save label**.`, `The Label column reads [[Accounts fax]]. Everything else on the row is unchanged.`],
    ],
    expect: `The label changes and nothing else does.`,
    why: `The label is the only thing that tells three fax lines apart at a glance.`,
  },
  {
    id: 'NUM-11', g: 'NUM', title: 'The Numbers export cannot be run as a formula', as: 'Admin A', min: 3,
    steps: [
      [`L2 → **Edit Label**, type {{=1+1}} and press **Save label**.`, `The Label column reads [[=1+1]].`],
      [`Press **Export** above the table.`, `[[Exported … numbers.]] and a file named [[numbers-]], then today's date, then [[.csv]].`],
      [`Open the file in a spreadsheet and find L2's row.`, `The Label cell shows the characters =1+1 as text, not the figure 2 (some spreadsheets show an apostrophe in front of it, some hide it). No cell in the file shows a result or an error.`],
      [`Look at the column [[Phone number]].`, `Each number is written as it is, a plus sign and digits, with NO apostrophe in front. That is on purpose: a cell that is only a plus sign and digits, or only a signed figure, cannot run anything, and an apostrophe there would show in the sheet and break the file if it were imported again. Everything else that begins with =, +, - or @ keeps the apostrophe: a number written with brackets or dashes, two numbers in one cell, a name or a label that starts with a sign.`],
      [`Put the label back: L2 → **Edit Label** → Accounts fax → **Save label**.`, `[[Accounts fax]] again.`],
    ],
    expect: `Nothing a customer typed into a label or a name is run as a formula by whoever opens the file, and a plain phone number is left as a phone number.`,
    why: `A spreadsheet runs a cell that begins with =, +, - or @, and a formula in a file somebody was sent can read the rest of the sheet or reach out to another machine. The Numbers export had no guard at all.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). NUM-02 passed. Needs a spreadsheet program.`,
  },
  {
    id: 'NUM-03', g: 'NUM', title: 'Give a line to somebody else', as: 'Admin A', min: 2,
    steps: [
      [`L3 → **Reassign fax line**.`, `A dialog [[Reassign fax line]] that begins: [[L3 is Admin A's fax line. This changes who it belongs to and nothing else: the number, its label and its licence stay as they are.]] A list [[Give it to]] without Admin A in it. The button cannot be pressed yet.`],
      [`Choose User B and press **Reassign fax line**.`, `A green message: [[L3 is now User B's fax line.]] The row reads [[Faxes go to User B's Inbox]].`],
    ],
    expect: `The line changes hands in one step and the row says whose it is now.`,
    why: `People leave and change jobs; the number and its history have to move without being bought again.`,
    needs: `ADD-04 passed (L3 exists).`,
  },
  {
    id: 'NUM-04', g: 'NUM', title: 'Take a line off somebody, then assign it', as: 'Admin A', min: 3,
    steps: [
      [`L3 → **Reassign fax line** → choose [[Nobody — take it off User B and leave it unassigned]] → **Reassign fax line**.`, `[[L3 is no longer assigned to anyone. Its faxes reach no Inbox until it is given to somebody.]] The row reads [[Nobody]] and, in amber, [[Not assigned to anyone, so its faxes reach no Inbox]]. Its first button is now **Assign fax line**.`],
      [`Open **Billing → Add-ons** and read the fax card.`, `Still [[3 held · 3 in use · 0 spare]]: a line nobody holds still uses its licence.`],
      [`Back on **Numbers**: L3 → **Assign fax line**.`, `A dialog [[Assign fax line]] that begins [[L3 is not assigned to anyone, so its faxes reach no Inbox.]] A list [[Who is it for?]] with no "Nobody" in it.`],
      [`Choose Admin A and press **Assign fax line**.`, `[[L3 is now Admin A's fax line.]]`],
    ],
    expect: `An unassigned line is shown as nobody's, in amber, keeps its licence, and can be given to somebody again.`,
    why: `An unassigned line silently swallows faxes; the screen has to say so where an admin will see it.`,
    needs: `NUM-03 passed.`,
  },
  {
    id: 'NUM-05', g: 'NUM', title: 'Release a line', as: 'Admin A', min: 3,
    steps: [
      [`L3 → **Release Number**.`, `A dialog [[Release fax number]]: [[Release L3? Admin A loses this fax line at once and can no longer send or receive faxes on it. For 30 days it can be brought back from Numbers › Released — unassigned. After 30 days it cannot be brought back. Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page.]] The 30 is the server's figure: with none from the server it says [[For a limited time]] and [[After that]]. It names no date on which the carrier gets the number.`],
      [`Press **Cancel**.`, `The dialog closes and L3 is still in the table.`],
      [`L3 → **Release Number** → **Release fax number**.`, `[[Number released. It is kept for 30 days in case you need it back, then given back to the carrier.]] L3 leaves the table.`],
      [`Open **Billing → Add-ons** and read the fax card.`, `[[3 held · 2 in use · 1 spare]].`],
      [`Reload **Inbox → Fax**.`, `L3 is no longer in [[Fax number]].`],
    ],
    expect: `Releasing takes the line away at once, frees its licence, and says the licence is still billed.`,
    why: `A released number that stays at the carrier keeps costing the provider; a customer must also know the licence charge goes on.`,
    needs: `NUM-04 passed (L3 is Admin A's).`,
  },
  {
    id: 'NUM-06', g: 'NUM', title: 'Bring a released line back', as: 'Admin A', min: 3,
    steps: [
      [`**Numbers → Released**.`, `Above the table a panel [[Can still be brought back]]: [[A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back.]] Its columns are [[Number]], [[Label]] and [[Time left to bring it back]]. L3's row reads [[30 days left]] (or 29: the server's count) and has a **Bring back** button. There is no "Goes back on" date.`],
      [`Press **Bring back** on L3.`, `The button reads [[Bringing back…]] for a moment. Then a green message in the server's own words: [[… is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.]] L3 leaves the panel.`],
      [`Open **Numbers → All numbers**.`, `L3 is back with its [[FAX]] badge, assigned to [[Nobody]], with [[Not assigned to anyone, so its faxes reach no Inbox]].`],
      [`Open **Billing → Add-ons** and read the fax card.`, `[[3 held · 3 in use · 0 spare]] again.`],
    ],
    expect: `Inside the time the server allows a released line comes back, unassigned, and uses a licence again.`,
    why: `Release is the one fax action that is easy to press by mistake.`,
    needs: `NUM-05 passed. Only somebody who may release numbers is offered Bring back (the PRM group).`,
  },
  {
    id: 'NUM-07', g: 'NUM', title: 'A fax line is never offered as a call number', as: 'Admin A', min: 4,
    steps: [
      [`**Admin settings → People** → any **More** menu → **Assign a number**.`, `Voice numbers are offered. The fax lines are not, although L3 is unassigned.`, 'o'],
      `Close it without choosing.`,
      [`**Directory → People** → User B's row menu → **Assign caller ID** (or **Change caller ID**). User B holds L2.`, `No fax line is offered as a caller ID, not even User B's own L2. Since round 3 the server marks each of a person's numbers that is a fax line, so the list is right when an admin edits somebody else.`, 'o'],
      `Close it without choosing.`,
      [`**Inbox → SMS / MMS**, open [[Your number]].`, `No fax line is listed as a number to text from.`],
      [`Open a call queue and its list of numbers to add.`, `No fax line is offered as a queue number.`, 'o'],
    ],
    expect: `In every place a number is picked for calls or texts, the fax lines are absent.`,
    why: `A fax line used as a caller ID or a queue number would ring nowhere and bill wrongly.`,
    needs: `NUM-06 passed (L3 is on the account and unassigned).`,
  },
  {
    id: 'NUM-08', g: 'NUM', title: 'Release again, then stop one licence', as: 'Admin A', min: 4,
    steps: [
      [`**Numbers** → L3 → **Release Number** → **Release fax number**.`, `Released as in NUM-05. The fax card on Add-ons reads [[3 held · 2 in use · 1 spare]].`],
      [`Open **Billing → Add-ons**.`, `With licences from more than one purchase the fax card has one **Stop** for each, named by what it is, for example [[Stop 1 at $… a number a month]], with the price that purchase was bought at.`],
      [`Press the **Stop** for a licence you bought in this run (not the one at $0), then **Stop at the end of the period**.`, `A green message saying it ends with the current plan period. Under the card: [[Stopping: 1 ends]] and a date. The card reads [[3 held · 2 in use · 0 spare]] until that date: the stopped licence is still held, and still counts towards the most you may hold, but it is no longer spare because it is not staying.`, 'o'],
      [`Open **Billing → Licences & resources → Licences**.`, `The line for that licence now says [[ends]] and the date.`],
      [`Back on Add-ons, press a **Stop** that is still there and confirm.`, `A red message [[Release a fax line first.]] Two licences carry on and two lines use them.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `The dialog does not say a licence is spare: a stopped licence cannot carry a new line. It says [[All your fax licences are in use. Adding this line buys another.]] with the price and [[Due today, before tax]]. Press **Cancel**.`],
    ],
    expect: `A spare licence can be stopped, it is clear which purchase is ending, a stopped licence is no longer offered to a new line, and a licence still in use cannot be stopped.`,
    why: `Stopping the wrong purchase, at the wrong price, is a billing dispute; and a line added on a licence that is already leaving would outlive it.`,
    caution: `Stopping cannot be taken back from this screen. From here on the company has the test fax line (ending 9495) and L2 in use, and L3 waiting out the time in which it can still be brought back.`,
    needs: `NUM-07 done.`,
  },
  {
    id: 'NUM-09', g: 'NUM', title: 'A released line does not come back without a spare licence', as: 'Admin A', min: 1,
    steps: [
      [`**Numbers → Released** → **Bring back** on L3. (It was released in NUM-08, and the licence stopped there left none spare.)`, `A red message, the server's sentence: [[No fax licence is spare.]] L3 stays in the panel [[Can still be brought back]] and is not in **All numbers**.`],
      [`Open **Billing → Add-ons** and read the fax card.`, `Still [[3 held · 2 in use · 0 spare]].`],
    ],
    expect: `A fax line is not brought back onto an account that has no licence for it.`,
    why: `A line that came back while no licence was spare would outlive its licence, and nobody would be paying for it.`,
    needs: `NUM-08 passed (L3 released, one licence stopped, none spare).`,
  },
  {
    id: 'NUM-10', g: 'NUM', title: 'A stopped licence is not on the next bill', as: 'Admin A', min: 1,
    steps: [
      [`Reload **Billing → Plan** and read the card [[Next Billing]] beside **Billing → Licences & resources → Licences**.`, `The licence that says [[ends]] and a date on the Licences tab is not a line of the next bill. The other licences are, each with its amount or [[No charge]].`],
    ],
    expect: `What has been stopped is paid up to the end of its period and is not charged again.`,
    why: `A bill that still lists a licence its owner has stopped is a charge they were told would not come.`,
    needs: `NUM-08 passed. LIC-07 says what the card looked like before.`,
  },

  /* ----------------------------------------------- Who may spend and release */
  {
    id: 'PRM-01', g: 'PRM', title: 'Somebody who may not change what the company pays cannot stop an add-on', as: 'Admin C', min: 1, opt: true,
    steps: [
      [`**Billing → Add-ons**, the fax card: **Stop**, then **Stop at the end of the period**.`, `A red message in the server's own words saying that the person's role does not allow it. Write the sentence in the note. The card does not say [[Stopping:]]. If the message is [[Release a fax line first.]] instead, the permission check did not refuse: record Fail.`, 'o'],
    ],
    expect: `The server refuses before it looks at the licence, and nothing is stopped.`,
    why: `Stopping an add-on commits the company's money, and until round 3 any signed-in member could do it with a hand-made request.`,
    needs: `Needs Admin C. Run now, while every licence is in use, so that a refusal that does not come cannot stop anything.`,
  },
  {
    id: 'PRM-02', g: 'PRM', title: 'May add a fax line, may not buy the licence for it', as: 'Admin C', min: 2, opt: true, flags: ['pay'],
    steps: [
      [`**People** → a **More** menu → **Add a fax line**, click one number and press **Continue to payment**.`, `The price table with [[Total today]]. The dialog cannot know that this person may not buy: adding a line and buying a licence are different permissions.`],
      [`Choose the card and press **Pay $…**.`, `A yellow box: the server's own sentence, then [[Nothing was charged and no fax line was added. A fax licence has to be bought by somebody who may change what the company pays for, on Billing › Add-ons. Once a licence is spare you can add this line with it.]] The card form is gone. Nothing was charged: look in the Stripe dashboard if you can.`, 'o'],
      [`Press **Back**.`, `The list of numbers again, and the dialog still works. Close it.`],
    ],
    expect: `The purchase is refused before any money moves, and the dialog says what was and was not done and who can do it.`,
    why: `A person who may add lines but not spend must not be able to spend by pressing the button the dialog offers.`,
    caution: `This presses Pay with a real card. If a payment is taken instead (a licence appears, or Stripe shows a charge), record Fail at once and tell the operator: the permission check is not enforcing.`,
    needs: `Needs Admin C, and the account reading 0 spare (after NUM-08).`,
  },
  {
    id: 'PRM-03', g: 'PRM', title: 'Release and Bring back are for people who may release', as: 'Admin C, then Admin A', min: 2, opt: true,
    steps: [
      [`Admin C: **Numbers → All numbers**. Look at the round buttons at the end of a voice row and of a fax row.`, `No **Release Number** on any row.`],
      [`Admin C: **Numbers → Released**.`, `The panel [[Can still be brought back]] lists L3 with its time left, and has no **Bring back** button.`],
      [`Admin A, the account owner: the same two pages.`, `**Release Number** and **Bring back** are there: nothing was taken from the people who may.`],
    ],
    expect: `Only somebody whose role holds Virtual Number → Release is offered either action.`,
    why: `The release routes asked for a permission no role has, and only logged, so any member could give the company's numbers away.`,
    needs: `Needs Admin C and a number in the Released panel (L3 from NUM-08).`,
  },
  {
    id: 'PRM-04', g: 'PRM', title: 'Change Plan is for people who may change what the company pays', as: 'Admin C, then Admin A', min: 1, opt: true,
    steps: [
      [`Admin C: **Billing → Plan**, beside [[Current Plan]].`, `No **Change Plan** button. (**Cancel Subscription** is not hidden by the portal; the server decides what it does, so leave it alone.)`],
      [`Admin A, the account owner: the same screen. (The company must not be on a trial.)`, `**Change Plan** is there: the account owner passes every permission check.`],
    ],
    expect: `The portal offers a plan change only to a role that holds Billing → Change Plan; the server refuses a hand-made request from anybody else (OPS-17).`,
    why: `Scheduling a plan change, withdrawing one and paying to change the plan all commit the company's money; until round 3 any signed-in member could ask for them.`,
    needs: `Needs Admin C.`,
  },

  /* ---------------------------------------------------------- Sending */
  {
    id: 'SND-01', g: 'SND', title: 'The Fax tab belongs to the line\'s owner', as: 'User B, then Admin A', min: 1, smoke: true,
    steps: [
      [`User B: reload the portal and open **Inbox**.`, `**Inbox** is in the navigation and has a **Fax** tab, although User B's role has no "send fax". [[Fax number]] holds L2 and nothing else.`],
      [`Admin A: **Inbox → Fax**, open [[Fax number]].`, `L2 is not in Admin A's list.`],
    ],
    expect: `Having a line gives User B the Fax tab; not having L2 keeps it out of Admin A's.`,
    why: `A fax line is private to one person, and the line itself is what grants access.`,
    needs: `ADD-02 passed (L2 is User B's).`,
  },
  {
    id: 'SND-02', g: 'SND', title: 'The new-fax panel and the files it refuses', as: 'User B', min: 3,
    steps: [
      [`**New** → **Send New Fax**.`, `A panel [[New fax]]. [[From:]] is L2. [[To:]] is empty. [[Upload a PDF]]. A box **Add a cover page**, not ticked (the COV group). Above the buttons: [[… of … included pages left this month on this line.]], both figures being the notebook's allowance, because nothing has been used yet; and [[A fax is one PDF. Attach it above, then send.]]`],
      [`Attach the .docx (drag it onto the box if the file chooser hides it).`, `[[Only PDF files are allowed]]`],
      [`Attach the PDF over 10 MB.`, `[[PDF file size must be 10MB or less]]`],
      [`Attach the 3-page PDF.`, `The file's name, its size, [[PDF]] and [[3 pages]]. [[This fax is inside the allowance — nothing extra to pay.]]`],
      `Leave the panel open for the next case.`,
    ],
    expect: `Only a PDF of 10 MB or less is accepted, its pages are counted, and the panel says what the fax will cost before it is sent.`,
    why: `The page count shown here is what the charge is worked out from.`,
  },
  {
    id: 'SND-03', g: 'SND', title: 'A fax to your own company is refused', as: 'User B', min: 1,
    steps: [
      [`With the 3-page PDF attached, type the number of the test fax line (ending 9495; copy it from Numbers) in [[To:]] and press **Send Fax**.`, `Refused: [[You can not send fax to your own company DID number.]] The panel stays open. Nothing appears in the list of conversations.`],
    ],
    expect: `The fax is refused and nothing is sent or counted.`,
    why: `Faxing between two numbers of one company is not supported; it must fail cleanly, not half-send.`,
  },
  {
    id: 'SND-04', g: 'SND', title: 'Send a three-page fax to an outside number', as: 'User B', min: 4, smoke: true, flags: ['fax'],
    steps: [
      `If the panel is not open: **New** → **Send New Fax**, and attach the 3-page PDF.`,
      [`Type the outside fax number in [[To:]] and press **Send Fax**.`, `[[Fax sent. 3 pages came from the allowance — nothing was charged. … pages left on this line this month.]], the figure being three fewer than the allowance. The panel closes. A conversation with the outside number appears, tagged [[Sent]].`],
      [`Open the conversation.`, `The file's own name exactly as you attached it (for example [[Three Pages Test.pdf]]), not a string of letters and digits; [[3 pages]]; and the status [[Sending…]] in amber. Before the fax is final a figure may or may not be shown beside the status: write down what you see.`, 'o'],
      [`Leave the conversation open and do not press anything, not even the refresh button.`, `Within a minute or a few the status becomes [[Delivered]] (green) by itself: since round 3 the open conversation asks again every 5 seconds while a fax in it is on its way. Beside it: [[Not charged]]. The conversation's row in the list says [[Delivered]] too.`],
      [`At the outside fax machine, look at what arrived.`, `All 3 pages, legible.`],
      [`Press the open control on the fax (**Open PDF**).`, `The PDF that was sent, in a new tab.`],
    ],
    expect: `The fax arrives complete, is called by the name it was attached under, turns to Delivered and Not charged without a reload, and the line has three pages fewer left.`,
    why: `This is the product: a page that leaves here must arrive there, and be counted once. Until round 3 a fax went on saying Sending long after the carrier had answered.`,
    needs: `ADD-02 passed (L2 is User B's). Name the 3-page PDF as the checklist says (a capital and a space), so its name can be read back.`,
  },
  {
    id: 'SND-05', g: 'SND', title: 'All, Sent, Received, Failed', as: 'User B', min: 1,
    steps: [
      [`In the conversation, above the faxes, press **Sent**.`, `The fax you sent.`],
      [`Press **Received**.`, `[[Nothing to show]] and [[No received faxes in this conversation.]]`],
      [`Press **Failed**.`, `[[No failed faxes in this conversation.]]`],
      [`Press **All**.`, `The fax again.`],
    ],
    expect: `Each choice shows only its own kind of fax, and says so plainly when there are none.`,
    why: `In a long conversation the failed faxes are the ones somebody is looking for.`,
    needs: `SND-04 passed.`,
  },
  {
    id: 'SND-06', g: 'SND', title: 'A fax that fails gives its page back', as: 'User B', min: 6,
    steps: [
      [`**New** → **Send New Fax**: attach the 1-page PDF, put the number that is not a fax machine in [[To:]], press **Send Fax**.`, `[[Fax sent. 1 page came from the allowance — nothing was charged. … pages left on this line this month.]], one fewer than SND-04 left.`],
      [`Open that conversation and leave it open, pressing nothing, until the status is final. It can take several minutes.`, `[[Failed]] (red); then a plain sentence about what happened and what to do; the carrier's own code in small print beginning [[Carrier code:]]; [[Not charged]]; and under it **Send again**. There is no line beginning "Reason:" any more. Write the sentence and the code in the note. For a number that answers but is not a fax machine the sentence is likely to read [[The number answered, but it is not a fax machine. Nothing was charged - check the number: Send again will not help unless a fax machine answers it.]] Another sentence is right too if it says what happened and what to do, and says nothing was charged.`, 'o'],
      [`Look at the list of conversations.`, `This conversation's row ends with the word [[Failed]], with a capital, not the stored word "failed".`],
      [`**New** → **Send New Fax**, and read the line above the buttons.`, `[[… of … included pages left this month on this line.]], the first figure being what SND-04 left: the failed fax gave its page back.`],
      `Close the panel.`,
    ],
    expect: `A failed fax says why in a sentence, keeps the carrier's code in small print, costs nothing, and its page returns to the allowance.`,
    why: `Nobody should pay, in money or in pages, for a fax that did not arrive, and "Fax Signaling Error" says nothing about what to do. The first real fax on this site failed this way.`,
    needs: `SND-04 passed.`,
  },
  {
    id: 'SND-07', g: 'SND', title: 'Send again asks first', as: 'User B', min: 1,
    steps: [
      [`Press **Send again** on the failed fax.`, `A dialog [[Send again]]: [[Send this fax to … again? It has 1 page. This fax is inside the allowance — nothing extra to pay.]] with **Cancel** and **Send fax**.`],
      [`Press **Cancel**.`, `Nothing is sent; the conversation is unchanged.`],
    ],
    expect: `Only a failed fax that you sent has Send again, and it says what sending again costs before it sends.`,
    why: `Send again can spend pages or money, so it has to ask.`,
    needs: `SND-06 passed.`,
  },
  {
    id: 'SND-08', g: 'SND', title: 'A PDF whose pages cannot be counted', as: 'User B', min: 2, opt: true,
    steps: [
      [`**New** → **Send New Fax**, and attach a password-protected PDF.`, `[[page count unavailable]], and a sentence that it [[will be sent as a single page - check your bill if it is longer.]]`],
      `Close the panel without sending.`,
    ],
    expect: `An uncountable document is said to be uncountable, not shown as one page.`,
    why: `"1 page" on a document nobody could read would be a wrong price stated as a fact.`,
  },
  {
    id: 'SND-09', g: 'SND', title: 'The fax carries the attached file\'s own name', as: 'User B', min: 1,
    steps: [
      [`Open the conversation of the 3-page fax from SND-04 and read the title of its bubble.`, `The name the PDF had when you attached it (for example [[Three Pages Test.pdf]]): your capital letters and your spaces. Not the long string of letters and digits the file is stored under.`],
    ],
    expect: `A fax is called by the name its sender knows it by. (That its document still opens an hour later is checked in RCV-05.)`,
    why: `The first real fax showed the random name the file was stored under, which nobody could recognise.`,
    needs: `SND-04 passed.`,
  },
  {
    id: 'SND-10', g: 'SND', title: 'A fax in the Failed view appears by itself', as: 'User B', min: 4,
    steps: [
      [`**New** → **Send New Fax**: attach the 1-page PDF, put the number that is not a fax machine in [[To:]], press **Send Fax**.`, `[[Fax sent. 1 page came from the allowance — nothing was charged. … pages left on this line this month.]]`],
      [`Open that conversation and press **Failed**. Then press nothing more.`, `The failed fax of SND-06 is listed. The new fax, still on its way, is not: the whole conversation is watched meanwhile, every 5 seconds, without marking anything read.`],
      [`Wait, without pressing anything or reloading. It can take several minutes.`, `The new fax appears in the Failed view by itself: [[Failed]] (red), its sentence, its small print [[Carrier code:]] and **Send again**. You did not press refresh.`],
      [`Press **All**.`, `Both failed faxes are there, and none of them says [[Sending…]] any more.`],
    ],
    expect: `Somebody waiting on the Failed view sees the fax when it fails, without a reload, and the page stops asking once every fax in the conversation is finished.`,
    why: `Before round 3 the Failed view said there were no failed faxes while one was about to fail, and nothing refreshed it.`,
    needs: `SND-06 passed. The fax fails, so its page goes back to the allowance: wait until it reads Failed before the Money group.`,
  },

  /* ------------------------------------------------ Money and the meter */
  {
    id: 'MON-01', g: 'MON', title: 'Billing shows the pages a line has used', as: 'Admin A', min: 1, smoke: true,
    steps: [
      [`**Billing → Licences & resources → Fax**, the line for L2.`, `[[3 of … included pages used]] (the second figure is the notebook's allowance), a short bar, [[1 fax · 3 pages sent]]. No warning.`],
    ],
    expect: `The meter counts the three delivered pages and not the page of the fax that failed.`,
    why: `This meter is what a customer checks a bill against.`,
    needs: `SND-04 passed. If SND-06 or SND-10 was run, wait until its fax reads Failed.`,
  },
  {
    id: 'MON-02', g: 'MON', title: 'Lower the allowance for the test', as: 'Back office, then Admin A and User B', min: 4, flags: ['set'],
    steps: [
      `Back office: **Add-ons** → the fax row's menu → **Edit**, and scroll to [[What it brings]].`,
      `Under [[Pages included per line, per month]] choose **Set to** and type 5; under [[Most pages in one fax]] choose **Set to** and type 3. (If MON-01 showed a number other than 3, use that number plus 2 in place of 5.)`,
      [`Press **Update add-on**.`, `The panel closes and the row is saved. If it will not save, the foot of the form says what has to be put right; if it still will not, stop and ask the operator to set the two figures instead.`, 'o'],
      [`Admin A: reload **Billing → Licences & resources → Fax**.`, `[[Pages included]]: [[5 a line, each month]]. [[Most pages in one fax]]: [[3]]. L2: [[3 of 5 included pages used]]. No warning yet.`],
      [`Admin A: open **Billing → Credit & payment** and write the [[Current balance]] in this case's note.`, `A figure in dollars and cents. A page is charged at the plan's fax rate, which is small beside a balance shown in cents, so this screen may not show a single page being charged; the exact amounts are read on the Fax tab in the cases below.`, 'o'],
      [`User B: reload the portal, then **Inbox → Fax → New → Send New Fax**.`, `[[2 of 5 included pages left this month on this line.]]`],
    ],
    expect: `The portal and the composer follow the lowered figures within a reload.`,
    why: `The allowance is a provider setting; lowering it is the only way to see overage without sending a thousand pages.`,
    caution: `From this step until MON-10 the allowance is 5 pages and the longest fax is 3 pages for every company on the site. Go straight on.`,
    needs: `MON-01 passed, and PS-01's notebook holds the two original figures.`,
  },
  {
    id: 'MON-03', g: 'MON', title: 'The last included pages, and the warning at four fifths', as: 'User B, then Admin A', min: 3, flags: ['fax', 'set'],
    steps: [
      [`User B: attach the 1-page PDF and put the outside fax number in [[To:]].`, `[[This fax is inside the allowance — nothing extra to pay.]]`],
      [`Press **Send Fax**.`, `[[Fax sent. 1 page came from the allowance — nothing was charged. 1 page left on this line this month.]]`],
      [`Admin A: reload the **Fax** tab on Billing.`, `L2: [[4 of 5 included pages used]] and a warning in a yellow box: [[1 page left this month before pages are charged.]]`],
      [`Admin A: look at the balance.`, `It has not moved.`],
    ],
    expect: `The warning appears at four fifths of the allowance, before anything costs money.`,
    why: `A meter that only speaks once it has started charging is a bill, not a warning.`,
    needs: `MON-02 passed.`,
  },
  {
    id: 'MON-04', g: 'MON', title: 'A fax partly beyond the allowance', as: 'User B, then Admin A', min: 5, flags: ['fax', 'set'],
    steps: [
      [`User B: **New → Send New Fax**, attach the 3-page PDF, put the outside fax number in [[To:]].`, `[[1 of 5 included pages left this month on this line.]] and [[2 of its 3 pages are beyond the allowance, charged per page.]]`],
      [`Press **Send Fax**.`, `[[Fax sent. 1 page came from the allowance and 2 pages were charged per page. No included pages are left on this line this month.]]`],
      [`Admin A: reload the **Fax** tab on Billing.`, `L2: [[5 of 5 included pages used]]; [[All included pages are used. Further pages this month are charged per page.]]; [[2 pages beyond the allowance · $…]]; [[3 faxes · 7 pages sent]]. Write the amount in the note: it is two pages at the plan's fax rate, so half of it is the rate a page.`],
      [`Admin A: look at the balance and write it in the note.`, `It should be lower by that amount. The screen shows cents, so you may see it fall by a cent or not at all. It must not have gone up, and must not have fallen by more than that amount rounded up to a cent.`, 'o'],
      [`User B: once that fax reads Delivered, open the conversation.`, `That fax reads [[3 pages]] and the same amount.`],
    ],
    expect: `Only the two pages beyond the allowance are charged, and the same amount is shown on Billing and on the fax.`,
    why: `A fax that straddles the allowance is where a charge is most easily doubled or dropped.`,
    needs: `MON-03 passed.`,
  },
  {
    id: 'MON-05', g: 'MON', title: 'Wholly beyond the allowance, and a double press', as: 'User B, then Admin A', min: 4, flags: ['fax', 'set'],
    steps: [
      [`User B: **New → Send New Fax** and attach the 3-page PDF.`, `[[No included pages left this month on this line (5 a month) — pages are charged per page.]] and [[All 3 pages of this fax are beyond the allowance, charged per page.]]`],
      `Remove the PDF with the cross on the file, without sending.`,
      [`Attach the 1-page PDF, put the outside fax number in [[To:]], and press **Send Fax** twice as fast as you can.`, `One message: [[Fax sent. 1 page was charged per page. No included pages are left on this line this month.]] One new fax in the conversation, not two.`],
      [`Admin A: reload the **Fax** tab on Billing.`, `L2: [[3 pages beyond the allowance · $…]]: one page's rate more than in MON-04, not two.`],
      [`Admin A: look at the balance and write it in the note.`, `Lower by one page's rate at most: about a cent, or no visible change.`, 'o'],
    ],
    expect: `Two presses send one fax and charge one page.`,
    why: `A double click is the commonest way to be charged twice.`,
    needs: `MON-04 passed.`,
  },
  {
    id: 'MON-06', g: 'MON', title: 'A charged fax that fails is given back', as: 'User B, then Admin A', min: 6, flags: ['set'],
    steps: [
      [`User B: **New → Send New Fax**, attach the 1-page PDF, put the number that is not a fax machine in [[To:]], press **Send Fax**.`, `A message beginning [[Fax sent. 1 page was charged per page.]]`],
      [`Refresh the conversation until that fax reads Failed.`, `The fax reads [[Not charged]].`],
      [`Admin A: reload the **Fax** tab on Billing.`, `L2 reads [[3 pages beyond the allowance]] and the amount of MON-05 again: the failed page is not counted.`],
      [`Admin A: look at the balance and write it in the note.`, `Back to what it was after MON-05: the page's charge went out once and came back once.`, 'o'],
    ],
    expect: `The failed fax is refunded once, in full, and drops out of the count.`,
    why: `Money taken for a fax that did not arrive has to come back without anybody asking.`,
    needs: `MON-05 passed.`,
  },
  {
    id: 'MON-07', g: 'MON', title: 'More pages than one fax may carry', as: 'User B', min: 1, flags: ['set'],
    steps: [
      [`**New → Send New Fax**, and attach the PDF of 7 pages or more.`, `In red: [[This PDF has 7 pages. One fax can carry at most 3 pages, so this one cannot be sent. Split it and send it in parts.]] (with your page count). **Send Fax** cannot be pressed.`],
      [`Replace it with the 3-page PDF and tick **Add a cover page**.`, `In red: [[With its cover page this fax has 4 pages. One fax can carry at most 3 pages, so this one cannot be sent. Send it without the cover page, or split it and send it in parts.]] **Send Fax** cannot be pressed. Untick the box and it can.`],
      `Close the panel without sending.`,
    ],
    expect: `A document over the limit, cover page included, is refused before anything is uploaded, and the message gives the limit.`,
    why: `The page limit is a provider setting, and a refusal after upload would look like a failed send.`,
    needs: `MON-02 passed (the limit is 3).`,
  },
  {
    id: 'MON-08', g: 'MON', title: 'The carrier\'s page count settles the bill', as: 'Operator', min: 5, opt: true, flags: ['op'],
    steps: [
      [`For each delivered fax, compare its pages on screen with the page count in the carrier's portal. This only reads.`, `Equal: the cost stays as charged. If the carrier sent fewer pages, the fax reads like [[3 pages sent of 5]], its cost is the lower one and the difference came back to the balance. If it sent more, it reads like [[7 pages sent, 5 expected]] and the difference was charged.`, 'o'],
    ],
    expect: `What the customer paid matches what the carrier says went down the line.`,
    why: `The page count at sending comes from the browser; the carrier's count is the last word.`,
    needs: `Cannot be forced by hand. Leave as Not run unless a fax happens to differ.`,
  },
  {
    id: 'MON-09', g: 'MON', title: 'No balance', as: 'An admin of a company with no balance and no credits', min: 4, opt: true, flags: ['fax'],
    steps: [
      [`Send a fax whose pages are beyond the line's included pages.`, `Refused before anything is sent, with a message that says why. Nothing is charged. Write the message in the note.`, 'o'],
      [`Send a fax that is wholly inside the included pages.`, `It goes: a fax inside the allowance needs no balance.`],
    ],
    expect: `Without money only the pages beyond the allowance are refused.`,
    why: `A licence that includes pages must deliver them even to an account with an empty balance.`,
    needs: `Needs such a company. Leave as Not run if you have none.`,
  },
  {
    id: 'MON-10', g: 'MON', title: 'Put the allowance back', as: 'Back office, then Admin A', min: 3, flags: ['set'],
    steps: [
      [`Back office: **Add-ons** → the fax row's menu → **Edit** → [[What it brings]]. Put [[Pages included per line, per month]] and [[Most pages in one fax]] back to exactly what the notebook holds (**Set to** and the figure, or **Not set** if that is what it was) and press **Update add-on**.`, `Saved.`, 'o'],
      [`Admin A: reload **Billing → Licences & resources → Fax**.`, `[[Pages included]] and [[Most pages in one fax]] read the notebook's figures again. L2: [[5 of … included pages used]] (the second figure is the allowance), no warning, and still [[3 pages beyond the allowance]] with the amount of MON-05.`],
      [`Admin A: open **Billing → Add-ons** and read the fax card.`, `The same two figures as the notebook.`],
    ],
    expect: `Both figures are back to the notebook's, on Billing and on the Add-ons card.`,
    why: `Until this passes every company on the site is being charged from its sixth page.`,
    caution: `Do not stop for the day before this case is a Pass. If the form will not save, the operator can set the figures from the server; say so in the note.`,
    needs: `Always run this if MON-02 was started, whatever happened in between.`,
  },

  /* -------------------------------------------------------- Receiving */
  {
    id: 'RCV-01', g: 'RCV', title: 'A new fax is noticed as it arrives', as: 'User B, with somebody at the outside fax', min: 3, smoke: true, flags: ['fax'],
    steps: [
      `User B: open **Inbox → Fax** and leave it on the list of conversations.`,
      `From the outside fax, send a 2-page fax to L2.`,
      [`Wait without reloading (or click away to another window and back).`, `Once the fax has arrived, within a few seconds (up to 30 if the server's notice did not come): one notice beginning [[New fax from]] with the sender's number, which is the number and never a contact's name; [[1 new]] on that conversation's row; [[1]] on the **Fax** tab. Not two notices for the one fax.`],
      [`Open the conversation.`, `The fax on the left-hand side, [[2 pages]], [[Received]] (green). No charge beside it; if any figure shows, write it in the note. Write down the name the document is titled with: a received fax has no file name of its own to keep. The [[1 new]] and the number on the tab go.`, 'o'],
      [`Press the open control on the fax.`, `The document the outside party sent.`],
    ],
    expect: `The fax appears by itself, is announced once, is counted as unread until opened, and opens.`,
    why: `Somebody has to learn a fax has come without looking for it. The server says so at once; the 30-second check is the fallback.`,
    needs: `ADD-02 passed (L2 is User B's).`,
  },
  {
    id: 'RCV-02', g: 'RCV', title: 'Received faxes cost nothing', as: 'User B, then Admin A', min: 2,
    steps: [
      [`User B: in that conversation press **Received**, then **Sent**, then **All**.`, `**Received**: only what came in. **Sent**: only what went out. **All**: both, in one conversation.`],
      [`Admin A: look at the balance, and at **Billing → Licences & resources → Fax**.`, `Neither has moved: a received fax costs nothing and is not counted.`],
    ],
    expect: `Receiving changes neither the balance nor the page count.`,
    why: `The licence includes receiving; a charge here would be a billing error on every inbound fax.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'RCV-03', g: 'RCV', title: 'Looking at part of a conversation does not mark it read', as: 'User B, with somebody at the outside fax', min: 4, flags: ['fax'],
    steps: [
      [`User B: in that conversation press **Failed**, and leave it there.`, `Whatever failed faxes it has, or [[Nothing to show]].`],
      `From the outside fax, send another fax to L2.`,
      [`Wait as in RCV-01, staying on **Failed**.`, `[[1 new]] appears on the row and stays.`],
      [`Press **All**.`, `The new fax is shown and the [[1 new]] goes.`],
    ],
    expect: `The unread count clears only when the whole conversation is shown.`,
    why: `Somebody looking at Failed has not seen the fax that just arrived.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'RCV-04', g: 'RCV', title: 'Only the owner sees the faxes, and the history follows the line', as: 'Admin A and User B', min: 5,
    steps: [
      [`Admin A: **Inbox → Fax**.`, `Admin A sees neither L2 nor these faxes.`],
      [`Admin A: **Numbers** → L2 → **Reassign fax line** → Admin A → **Reassign fax line**.`, `[[L2 is now Admin A's fax line.]]`],
      [`Admin A: reload **Inbox → Fax** and choose L2 in [[Fax number]].`, `L2's conversations, with everything sent and received so far.`],
      [`User B: reload the portal.`, `No **Fax** tab: User B has no line now.`],
      [`Admin A: **Numbers** → L2 → **Reassign fax line** → User B → **Reassign fax line**.`, `[[L2 is now User B's fax line.]]`],
      [`User B: reload the portal.`, `The **Fax** tab and the history are back.`],
    ],
    expect: `Whoever holds the line, and nobody else, sees its faxes; the history moves with the line.`,
    why: `Faxes are often confidential, and an admin is not automatically entitled to read them.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'RCV-05', g: 'RCV', title: 'A received fax still opens later', as: 'User B', min: 1,
    steps: [
      [`An hour or more after RCV-01, open the received fax's PDF again.`, `It still opens.`],
      [`Do the same with the 3-page fax you sent in SND-04 (**Open PDF**).`, `It still opens too.`],
    ],
    expect: `The document opens long after the carrier's own link would have run out.`,
    why: `The copy is kept on this site, not at the carrier.`,
    needs: `RCV-01 passed. Come back to this at the end of the run.`,
  },
  {
    id: 'RCV-06', g: 'RCV', title: 'The carrier got an answer for every event', as: 'Operator', min: 2, flags: ['op'],
    steps: [
      [`In the carrier's portal open Debugging → webhooks. This only reads.`, `Each event for the faxes above was answered 200, with no retries.`],
      [`Where the portal shows the answer's body, read one.`, `Since round 3 it is just [[{"success":true}]]: nothing about the event, the line or the person it belongs to.`, 'o'],
    ],
    expect: `No event was refused or retried.`,
    why: `A retried event is how a fax is charged, refunded or announced twice.`,
  },
  {
    id: 'RCV-07', g: 'RCV', title: 'The notice reaches the person on any page, and the bell shows it', as: 'User B, with somebody at the outside fax', min: 3, flags: ['fax'],
    steps: [
      `User B: open the **Dashboard** (not the Inbox) and leave it. From the outside fax, send a 2-page fax to L2.`,
      [`Watch the Dashboard without touching it.`, `Within a few seconds a notice [[New fax from]] and the sender's number, once. Not a second one half a minute later: the 30-second refresh finds the fax too and says nothing more.`],
      [`Open the bell in the header.`, `A panel [[Notifications]] with an entry whose source reads [[Fax]], whose text is [[New fax from]] and the number, and which has **Open Inbox**. The bell's filters include **Fax**.`],
      [`Press **Open Inbox** on that entry.`, `The Inbox opens on its **Fax** tab, not on SMS, with [[1 new]] on the conversation.`],
    ],
    expect: `The person is told at once wherever they are in the portal, the bell keeps the notice, and it leads to the fax.`,
    why: `Before round 3 a new fax was found only by the Fax tab asking again, and nothing was shown on other pages.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'RCV-08', g: 'RCV', title: 'The e-mail says a fax arrived and carries no document', as: 'User B, in their mailbox', min: 2,
    steps: [
      [`Open User B's mailbox and find the message that came with RCV-07's fax (or RCV-01's).`, `One message, with the subject [[New fax from]] the sender's number [[on]] L2.`],
      [`Read it.`, `[[Hello]] and your first name; [[A fax from]] the sender's number [[has arrived on your fax line]] L2 and [[It has 2 pages.]]; a link [[Open the Fax tab of your Inbox]] followed by [[to read it.]]; and last: [[The fax itself is not attached to this message and is not linked from it: a fax can carry private information, so it is only shown once you have signed in.]] No attachment, and the one link goes to the portal's Inbox: none goes to a PDF, a document or the carrier.`],
      [`Press the link while signed in; then, in a private window where you are not signed in, press it again.`, `Signed in: the Inbox on its **Fax** tab. Signed out: the sign-in page, and after you sign in you land on the portal's usual first page, because it does not remember where you were going. Sign in first, then press the link again.`],
    ],
    expect: `The e-mail says who, which line and how many pages, leads to the Fax tab, and carries nothing a stranger could read.`,
    why: `A fax can hold medical or legal content, and e-mail is not where it belongs.`,
    needs: `RCV-07 or RCV-01 passed, and User B's mailbox. If no message came, first check that User B's e-mail address is right and that e-mails for messages are not switched off in their own notification settings, then record Fail.`,
  },

  /* ------------------------------------------------------ Fax history */
  {
    id: 'HIS-01', g: 'HIS', title: 'The history table and what it shows', as: 'Admin A', min: 3,
    steps: [
      [`**Admin settings → Billing → Licences & resources**, tab **Fax**; scroll down below the fax lines.`, `A card headed [[History]]: [[Every fax in the days chosen, newest first. Days and times are in UTC, the clock a line's monthly pages are counted by.]] Beside it [[Showing]] and the first and last day of this month. Under it [[Every fax line on this account.]]`],
      [`Read the controls and the table headings.`, `[[First day]], [[Last day]], [[Fax line]], [[Direction]], [[Status]] and **Download CSV**. Headings [[Date (UTC)]], [[Line]], [[Direction]], [[To / from]], [[Status]], [[Pages]], [[Settled pages]], [[Included]], [[Charged]], [[Rate a page]], [[Cost]], [[Refunded]] and [[Finished (UTC)]]. At the foot [[Faxes 1 to]] and the total, **Previous**, [[Page 1 of 1]] and **Next**.`],
      [`Find the 3-page fax from SND-04.`, `Its date and time in UTC, not in your own time zone; L2 with its owner's name under it; Direction [[Sent]]; Status [[Delivered]]; Pages 3, Included 3, Charged 0 and Cost [[$0.00]].`],
      [`Find the fax from MON-04 (1 page from the allowance, 2 charged).`, `Pages 3, Included 1, Charged 2, [[Rate a page]] the plan's fax rate, and [[Cost]] the amount you wrote down in MON-04. A price under a cent is shown in full, never rounded to a whole cent. It agrees with the Fax tab's [[2 pages beyond the allowance]] and its amount.`],
      [`Find the fax from MON-06 (charged, then failed).`, `Status [[Failed]] in red, with the carrier's own code under it (the code as the carrier gave it, not the sentence the conversation shows); Refunded [[Yes]]. Write down the code and what Refunded and Cost say.`, 'o'],
      [`Find a fax received in the Receiving group.`, `Direction [[Received]], and [[From]] (not "To") over the sender's number. Whatever the server did not send for it is said in words, such as [[Not set]], [[Not settled]] or [[Not recorded]], never as 0. Write down what each column says.`, 'o'],
    ],
    expect: `Every fax of the run is there once, with its pages and money as the server sent them, and nothing the server left out is shown as zero.`,
    why: `This is the table a company reads to check its fax bill, so a figure must be the server's and a missing one must be said.`,
    needs: `Run after the Receiving group, and after MON-10 so that the MON faxes are settled.`,
  },
  {
    id: 'HIS-02', g: 'HIS', title: 'Narrowing the history and choosing the days', as: 'Admin A', min: 2,
    steps: [
      [`Open **Fax line** and choose L2, then put it back to [[Every line]].`, `Each line is listed as its number and its owner. Only L2's faxes are shown while it is chosen.`],
      [`Choose Direction **Sent**, then Status **Failed**.`, `Only the sent faxes, then only those that failed. A choice with nothing in it says [[No faxes in these days with these filters.]] Put both back to [[Sent and received]] and [[Any status]].`],
      [`Put **Last day** before **First day**.`, `In red: [[The first day is after the last day.]] No table, and **Download CSV** cannot be pressed. Put the days back.`],
    ],
    expect: `Each choice narrows the list as it says, and an impossible range is refused in words.`,
    why: `A company reading a month's fax bill needs to find one line's failed faxes without scrolling through everything.`,
    needs: `HIS-01 passed.`,
  },
  {
    id: 'HIS-03', g: 'HIS', title: 'Download the history as a CSV file', as: 'Admin A', min: 2,
    steps: [
      [`Press **Download CSV**.`, `A file named [[fax-history_<first day>_<last day>.csv]] (for this month, the first and last day of the month in the form 2026-10-01). Beside the button: [[faxes written to the file.]] with the total in front.`],
      [`Open the file in a spreadsheet.`, `The first row is the column names: [[fax_id]], [[created_at]], [[finished_at]], [[did_number]], [[user_name]], [[user_uuid]], [[direction]], [[remote_number]], [[status]], [[failure_reason]], [[pages]], [[settled_pages]], [[allowance_pages]], [[charged_pages]], [[rate]], [[cost]] and [[refunded]]. One row for each fax of the whole range, not just the page on screen. No cell is a formula: a name or a reason that begins with =, +, - or @ has an apostrophe in front. A telephone number that is only a plus sign and digits is written as it is, with no apostrophe (in a portal published before 2 October 2026, 16:00 UTC it has one; neither is a fault). No file name and no web address of any document. (Choose Status **Failed** and download again: the file then holds only the failed faxes, as many as the table says.)`],
    ],
    expect: `The file is the whole chosen range, narrowed as the table is, with nothing in it a spreadsheet can run.`,
    why: `A name, a far-end number or a carrier's reason can begin with a sign a spreadsheet takes for the start of a formula.`,
    needs: `HIS-01 passed.`,
  },
  {
    id: 'HIS-04', g: 'HIS', title: 'Somebody who may not buy numbers sees only their own lines', as: 'An admin whose role may not buy numbers', min: 1, opt: true,
    steps: [
      [`**Billing → Licences & resources → Fax**, the card **History**.`, `[[Your own fax lines only. Somebody who may buy numbers for the company sees every line.]] Only the faxes of their own lines are listed.`],
    ],
    expect: `The history is the person's own, and the page says so.`,
    why: `A fax history names who sent what; it must not reach people who may not see another person's line.`,
    needs: `Needs an admin whose role holds no Virtual Number → Buy (not Admin C).`,
  },

  /* ------------------------------------------------------- Cover page */
  {
    id: 'COV-01', g: 'COV', title: 'A fax with a cover page', as: 'User B, and the outside fax', min: 5, flags: ['fax'],
    steps: [
      [`**Inbox → Fax → New → Send New Fax**.`, `A box **Add a cover page** under the file box, not ticked.`],
      [`Attach the 1-page PDF, put the outside fax number in [[To:]] and tick **Add a cover page**.`, `Three fields: [[To (name)]], [[Subject]] and [[Note]], and: [[Goes in front of your PDF as the first page, with who the fax is to and from, the date and the number of pages. It counts as a page.]] Under the file's name: [[1 page + cover page = 2]].`],
      [`Type a name in To (name), Signed contract in Subject and Please countersign and fax back. in Note.`, `Above the buttons the sentence counts two pages: [[This fax is inside the allowance — nothing extra to pay.]]`],
      [`Press **Send Fax**.`, `[[Fax sent. 2 pages came from the allowance — nothing was charged. … pages left on this line this month.]] The cover came out of the allowance: it is a page.`],
      [`Open the conversation. Once it reads [[Delivered]], press the open control (**Open PDF**).`, `A PDF of 2 pages: the cover first, then the page you attached. The fax is titled with the attached file's own name, not the name of a cover, and reads [[2 pages]].`],
      [`At the outside fax machine, look at what arrived.`, `Page 1 is the cover: [[FAX]] in large letters, then [[To:]] (the name you typed and the outside number), [[From:]] (User B's name and L2), [[Date:]] (today, with the month as a word), [[Subject:]] Signed contract, [[Pages:]] [[2 pages, including this cover page]], and under a line [[Note:]] with your note. Page 2 is the page you attached. Both legible.`],
    ],
    expect: `The cover is page 1 of one document, is counted as a page everywhere, and says who, to whom, when and how many pages.`,
    why: `A cover page that is not counted would be a page the customer is not told about, and not billed for.`,
    needs: `MON-10 passed. Name the PDF as the checklist says.`,
  },
  {
    id: 'COV-02', g: 'COV', title: 'The cover page choice, characters it cannot print, a protected PDF', as: 'User B', min: 3,
    steps: [
      [`Open **New → Send New Fax** again, then reload the portal and open it once more.`, `**Add a cover page** is still ticked each time: the choice is remembered for this person in this browser. The three fields are empty: what was typed is kept nowhere.`],
      [`In To (name) type two Chinese or Cyrillic letters.`, `Under the fields: [[A cover page is printed in Western European letters only. These characters will be printed as "?":]] and the two letters. A fax can still be sent: it prints "?" in their place.`],
      [`Untick **Add a cover page**, reload, and open **Send New Fax**.`, `Not ticked: the choice is off again. Close the panel.`],
      [`If you have a password-protected PDF: attach it, tick the cover and press **Send Fax**.`, `Nothing is sent, the panel stays open with the file still attached, and a sentence says a cover page cannot be added: [[This PDF is password-protected, so a cover page cannot be added to it and nothing was sent. Send it without a cover page, or remove the protection first.]] or [[A cover page could not be added to this PDF, so nothing was sent. Send it without a cover page, or choose another PDF.]] Untick the box and the same file can be sent as it is. Skip this step, and say so, if you have no such file.`, 'o'],
    ],
    expect: `The choice is remembered and the text is not, characters that cannot be printed are said before sending, and a PDF a cover cannot go on is not sent.`,
    why: `What is typed on a cover page can name a patient or a client, so only the on/off choice may be kept.`,
    needs: `COV-01 passed.`,
  },

  /* ------------------------------------------------ Doing things twice */
  {
    id: 'TWO-01', g: 'TWO', title: 'Send again, pressed twice', as: 'User B', min: 2,
    steps: [
      `On the failed fax from SND-06 press **Send again**.`,
      [`Press **Send fax** twice quickly.`, `One new fax in the conversation, not two. (It fails again, as that number is not a fax machine, and its page is given back.)`],
    ],
    expect: `Two presses make one fax.`,
    why: `The confirmation button is pressed twice more often than any other.`,
    needs: `SND-06 passed, and MON-10 passed if the Money group was run.`,
  },
  {
    id: 'TWO-02', g: 'TWO', title: 'The connection drops as you send', as: 'User B', min: 4, opt: true, flags: ['fax'],
    steps: [
      `Start a 1-page fax to the outside fax number.`,
      [`Switch the network off the moment you press **Send Fax**, and wait for the message.`, `[[No answer from the server, so this fax may not have been sent. Press Send again - it will not be sent twice.]] If the network went before the PDF finished uploading you see an upload error instead; switch back on and try the timing again.`, 'o'],
      [`Switch the network back on and press **Send Fax** again.`, `Either [[Already sent - not sent again.]] (the first press had got through) or an ordinary [[Fax sent. …]] Either way one fax and one charge.`],
    ],
    expect: `However the timing falls, exactly one fax goes out.`,
    why: `After silence from the server the natural thing is to press Send again; that must be safe.`,
  },
  {
    id: 'TWO-03', g: 'TWO', title: 'Two admins choose the same number', as: 'Two admins', min: 5, opt: true,
    steps: [
      `Both admins open **Add a fax line** and choose the same number.`,
      [`Both press the button at the same moment.`, `One gets the line. The other is told the number [[could not be held]] or [[was not added]], and that [[Nothing was charged.]]`, 'o'],
      `If a payment step opens for either of you, press **Back**: this case is not a payment.`,
      `Afterwards release the line that was added (**Numbers** → **Release Number**) unless you mean to keep it.`,
    ],
    expect: `One line is added, once, and the loser is told plainly that nothing was charged.`,
    why: `Two people working through a list of new starters will collide on a number sooner or later.`,
    caution: `This adds one more fax line, on the licence that is spare until the end of the period. Release it afterwards.`,
    needs: `Needs a second admin. Leave as Not run if you have none.`,
  },
  {
    id: 'TWO-04', g: 'TWO', title: 'The carrier repeats a final event', as: 'Operator', min: 3, flags: ['op'],
    steps: [
      [`From the carrier's portal, re-deliver a "delivered" or "failed" event for one fax. This is not read-only: it sends the event again.`, `No second fax, no second refund or charge, and the balance does not move.`],
    ],
    expect: `A repeated final event changes nothing.`,
    why: `Carriers retry; each fax must be settled exactly once.`,
  },
  {
    id: 'TWO-05', g: 'TWO', title: 'A late "sending" event', as: 'Operator', min: 3, flags: ['op'],
    steps: [
      [`From the carrier's portal, re-deliver an old "sending" event for a fax that already reads Delivered. This is not read-only.`, `The fax stays [[Delivered]].`],
    ],
    expect: `A finished fax stays finished.`,
    why: `Events can arrive out of order, and a delivered fax must not go back to pending or be refunded.`,
  },
  {
    id: 'TWO-06', g: 'TWO', title: 'The carrier repeats a "received" event', as: 'Operator', min: 3, flags: ['op'],
    steps: [
      [`From the carrier's portal, re-deliver the "received" event of the fax from RCV-01. This is not read-only: it sends the event again.`, `No second notice in User B's browser, no second e-mail, no second copy of the fax, and [[1 new]] does not come back on a conversation that was already read.`],
    ],
    expect: `A repeated arrival tells nobody a second time.`,
    why: `Carriers retry, and an e-mail sent twice for one fax would be noise people learn to ignore.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'TWO-07', g: 'TWO', title: 'Send again delivers a fax that failed', as: 'User B, with somebody at the outside fax', min: 5, opt: true, flags: ['fax'],
    steps: [
      `Ask whoever is at the outside fax to switch the machine off, or take its line out.`,
      [`**New → Send New Fax**: attach the 1-page PDF, put the outside fax number in [[To:]] and press **Send Fax**.`, `[[Fax sent. …]]`],
      [`Open the conversation and wait until it reads [[Failed]].`, `[[Failed]] (red) with a sentence about what happened (write it down; for a machine that is switched off it is likely to say nobody answered), the carrier's small print and **Send again**.`, 'o'],
      `Ask for the machine to be switched on again.`,
      [`Press **Send again**, then **Send fax**.`, `A new fax appears under the failed one at once and reads [[Sending…]]. The failed one stays [[Failed]].`],
      [`Wait, pressing nothing.`, `The new fax becomes [[Delivered]] by itself. Its title is the same file name as the failed one's. At the machine: the page arrives.`],
    ],
    expect: `A fax that failed for a reason that passes can be sent again, from the same screen, and arrives.`,
    why: `This is exactly what happened to the first real fax on this site: it failed at the carrier's handshake and Send again delivered it.`,
    needs: `Needs a machine you can switch off. It delivers a page, so run it after MON-10. Leave as Not run if you cannot.`,
  },

  /* ------------------------------------------------ Phone and tablet */
  {
    id: 'MOB-01', g: 'MOB', title: 'The fax list and a conversation on a phone', as: 'User B', min: 3,
    steps: [
      [`Open **Inbox → Fax** at phone width.`, `The list scrolls; the page behind it does not; nothing runs off the side.`],
      [`Open the longest conversation.`, `It scrolls inside itself. The header (back arrow, name, the other party's number, refresh) stays in place.`],
      [`Read the header.`, `The name and number are readable. No "From" chip on a phone; it appears on a laptop.`],
      [`Find a fax with a long file name.`, `The name is shortened with "…", never wider than the bubble.`],
      [`Look at the row **All / Sent / Received / Failed**.`, `All four on one line, none cut off.`],
      [`If any conversation has unread faxes, look at its "… new" and the number on the **Fax** tab.`, `Both fit; the tab is no taller than the one beside it.`],
    ],
    expect: `Everything on the Fax tab can be read and reached at phone width.`,
    why: `A fax is often checked from a phone, away from the desk.`,
  },
  {
    id: 'MOB-02', g: 'MOB', title: 'New fax and Send again on a phone', as: 'User B', min: 2,
    steps: [
      [`**New** → **Send New Fax** at phone width.`, `**Send Fax** and **Cancel** are visible without scrolling. The flag shows once. The sentences about included pages wrap inside the panel.`],
      `Close the panel.`,
      [`Press **Send again** on a failed fax.`, `The question fits the screen and **Send fax** can be reached.`],
      `Press **Cancel**.`,
    ],
    expect: `A fax can be composed and re-sent with every button in reach.`,
    why: `A Send button below the fold on a phone is a fax that never goes.`,
  },
  {
    id: 'MOB-03', g: 'MOB', title: 'Add-ons, Buy licences and Add a fax line on a phone', as: 'Admin A', min: 3,
    steps: [
      [`Open **Billing → Add-ons** at phone width.`, `The fax card fits. **Buy licences** and **Add a fax line** are inside the screen. The page does not scroll sideways.`],
      [`Press **Buy licences**.`, `The quantity, the price table and the **Pay** button can all be reached by scrolling inside the dialog.`],
      `Close it with the cross. Do not pay.`,
      [`Press **Add a fax line**.`, `The dialog fits the screen, or scrolls inside itself; **Add fax line** (or **Continue to payment**) can be reached.`],
      `Press **Cancel**.`,
    ],
    expect: `Both dialogs are fully usable at phone width, without paying.`,
    why: `A payment form whose Pay button cannot be reached loses the sale; one that cannot be closed is worse.`,
  },
  {
    id: 'MOB-04', g: 'MOB', title: 'Numbers and its dialogs on a phone', as: 'Admin A', min: 3,
    steps: [
      [`Open **Numbers → All numbers** at phone width.`, `The table scrolls sideways inside its own box; the page does not. The buttons at the end of a fax row can be reached.`],
      [`On a fax row press **Release Number**.`, `The dialog fits the screen, with its long sentence wrapped.`],
      `Press **Cancel**.`,
      [`On a fax row press **Reassign fax line**.`, `The dialog fits the screen.`],
      `Press **Cancel**.`,
    ],
    expect: `The table and both dialogs fit; nothing is released or reassigned.`,
    why: `The Release dialog's warning is long, and it is the one that must be read.`,
  },
  {
    id: 'MOB-05', g: 'MOB', title: 'Billing\'s Fax tab and People on a phone', as: 'Admin A', min: 2,
    steps: [
      [`Open **Billing → Licences & resources → Fax** at phone width.`, `Every line is inside the screen; a warning, if there is one, wraps.`],
      [`Open **Admin settings → People**.`, `The table scrolls sideways inside its own box; the page does not.`],
    ],
    expect: `Neither page scrolls sideways as a whole.`,
    why: `A page that slides sideways hides its own right-hand column, which is where the actions are.`,
  },
  {
    id: 'MOB-06', g: 'MOB', title: 'Landscape, and tablet width', as: 'Admin A or User B', min: 2,
    steps: [
      [`Rotate the phone to landscape on the Fax tab and on the Add-ons page.`, `Nothing is cut off.`],
      [`Look at the Fax tab, the Add-ons page and Numbers at tablet width (768 px).`, `Nothing overlaps or runs off the side.`],
    ],
    expect: `The same screens hold together in landscape and at tablet width.`,
    why: `Layouts break at the widths nobody designed for.`,
  },
  {
    id: 'MOB-07', g: 'MOB', title: 'The history, the cover page and the Released panel on a phone', as: 'Admin A, then User B', min: 2,
    steps: [
      [`Admin A: open **Billing → Licences & resources → Fax** at phone width and scroll to **History**.`, `The filters wrap inside the window and every one can be reached, **Download CSV** included. The table scrolls sideways inside its own box; the page does not.`],
      [`User B: **New → Send New Fax** at phone width, with **Add a cover page** ticked.`, `The box, [[To (name)]], [[Subject]], [[Note]] and the line about letters that cannot be printed all fit; **Send Fax** stays in the window. Close the panel.`],
      [`Admin A: **Numbers → Released** at phone width.`, `The panel [[Can still be brought back]] fits, and its rows and **Bring back** can be reached.`],
    ],
    expect: `The three round-3 screens fit a phone, with every button in reach.`,
    why: `A thirteen-column table and a long dialog are what break first on a phone.`,
    needs: `Needs a released number for the last step (L3 from NUM-08, or Call number X).`,
  },

  /* ------------------------------------------- Sign-out and notices */
  {
    id: 'OUT-01', g: 'OUT', title: 'Sign out ends this session only', as: 'Admin A, in two browsers', min: 2, smoke: true,
    steps: [
      `Sign in as Admin A in a second browser as well, and leave it open.`,
      [`In the first browser click your avatar and press **Sign out**.`, `The button reads [[Signing out…]] for a moment, then the sign-in page: [[Log in to your account]].`],
      [`In the first browser open the portal's address again.`, `The sign-in page: you are not signed in.`],
      [`In the second browser open another page.`, `Still signed in: signing out ends the one session, not every device.`],
    ],
    expect: `The browser you signed out of is signed out for good; the other one is untouched.`,
    why: `Sign out used to only forget the session in the browser, leaving it alive on the server.`,
  },
  {
    id: 'OUT-04', g: 'OUT', title: 'Sign out leaves only what belongs to the browser', as: 'Admin A', min: 4,
    steps: [
      [`Sign in as Admin A and use the portal for a few minutes: open **Inbox**, **People**, **Numbers** and **Billing**, and in **Directory → People** open a row's **More** menu and choose **Add to favourites**.`, `The person shows in **Directory → Favourites**.`],
      [`Open the browser's storage panel (Chrome and Edge: F12, then **Application**; Firefox: F12, then **Storage**), then **Local Storage** → this site, and **Session Storage** → this site. Read the NAMES of the entries. Never read a value out, and never copy one into a note.`, `Several entries, among them the session's own ({{ucaas-public-token}}) and the favourites ({{mcm-directory-favourites}}).`],
      [`Press your avatar → **Sign out**, wait for the sign-in page, and look at both lists again.`, `Local Storage holds only entries that belong to the browser and not to a person: {{ucaas-device-id}}; {{ucaas-device-secret}} and {{ucaas-remember-device}} (the sign-in page's "remember this device" box); {{mcm-theme}}; {{org_uuid}}; names that begin {{mcm-site-info:}}; the two panel widths, {{mcm_chat_sidebar_width_v2}} and {{mcm_contact_panel_width}}; {{unified_webrtc_audio_devices_v1}}; {{mcm_sip_browser_contact_v1}}; {{signup_v2}}; and {{fax695TestRun.v1}}, which is this page's own record of your results. Not every one of them need be there. Session Storage is empty.`],
      [`Look for anything else.`, `No {{ucaas-public-token}}, no {{mcm-directory-favourites}}, no {{mcm.pendingNumberPurchases.v1}}, and no name that ends in a person's id. If there is an entry you do not recognise, write its NAME in the note, never its value, and ask the developer.`, 'o'],
    ],
    expect: `After signing out the browser keeps what belongs to the device (which browser it is, its theme, its panel widths, its microphone) and nothing that belongs to the person.`,
    why: `Sign out used to remove the session and one other entry. Everything else the portal had written for the person stayed readable in the browser's storage.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). Needs a browser whose developer tools show Local Storage and Session Storage.`,
  },
  {
    id: 'OUT-05', g: 'OUT', title: 'The next person on this browser sees nothing of the last', as: 'Admin A, then User B, in ONE browser', min: 4,
    steps: [
      [`Admin A, signed in: **Directory → People** → a row's **More** menu → **Add to favourites**. If the company has an outside contact: **Directory → Contacts**, click the contact, type a word of your own in [[Add a label]] and press **Add**.`, `The person is in **Directory → Favourites**. The label shows on the contact, above [[Labels are yours and are kept in this browser. They do not reach the contact record, so they will not follow you to another device or appear for anyone else on your team.]]`],
      `Press your avatar → **Sign out** and, in the SAME browser, sign in as User B.`,
      [`User B: open **Directory → Favourites**.`, `[[No favourites yet — open People or External Contacts and use the ☆ on a row to pin someone here.]] The person Admin A starred is not there.`],
      [`User B: if User B's role can open **Directory → Contacts**, click the same contact.`, `No label on it: the word Admin A typed is not shown, and is not offered when you start typing in [[Add a label]].`, 'o'],
      `Sign out, and sign in as Admin A again. The favourite and the label are gone for Admin A too: they were forgotten at sign-out, which is what this case checks.`,
    ],
    expect: `Nothing one person kept in this browser is shown to the next person who signs in on it.`,
    why: `At a shared desk the next person is a colleague, and on a shared machine it can be somebody from another company. They used to be shown the last person's favourites and filters, and could read the rest out of the browser's storage.`,
    caution: `If the company limits a person to one session, signing User B in here signs User B's other browser out: sign it in again afterwards.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC).`,
  },
  {
    id: 'OUT-06', g: 'OUT', title: 'A message being typed is not left for the next person', as: 'Admin A, in one tab and then in two', min: 5,
    steps: [
      [`**Chat**: open a conversation with a colleague, type a sentence you will recognise into the message box, and do NOT send it.`, `The sentence is in the box.`],
      [`From that same screen press your avatar → **Sign out**. On the sign-in page open the storage panel → **Session Storage** → this site.`, `Empty: no entry there holds the sentence.`],
      [`In the same tab sign in as Admin A again and open the same conversation.`, `The message box is empty, and the sentence is nowhere on the page.`],
      [`Now with two tabs. Open the portal in a second tab of the same browser, and in the SECOND tab open the conversation and type another sentence without sending it. Go to the FIRST tab and press your avatar → **Sign out**.`, `The second tab, which you did not touch, goes to the sign-in page by itself (OUT-08).`],
      [`In the second tab sign in as Admin A again and open the same conversation. Then look at that tab's **Session Storage**.`, `The message box is empty, and no entry holds the second sentence: the tab that learned its session was gone emptied its own drafts before it reloaded.`],
    ],
    expect: `An unsent message is gone from the browser at sign-out, in the tab that signs out and in every other tab, and is not shown after the next sign-in.`,
    why: `The Messenger wrote its unsent drafts back into the browser as the page was torn down, after sign-out had emptied it; and a draft typed in a second tab stayed in that tab's own storage, which the sign-out could not reach. The next person to sign in on the tab was shown what the last one had been typing. A draft is now also kept under the person as well as the conversation, so one that is left behind is nobody else's to be shown.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). Needs Chat on the company's plan.`,
  },
  {
    id: 'OUT-08', g: 'OUT', title: 'Other tabs follow a sign-out; a tab with no session is left alone', as: 'Admin A, in three tabs of one browser', min: 3,
    steps: [
      `Sign out, so that this browser holds no session. On the sign-in page type half an e-mail address into the e-mail box and leave that tab as it is: it is the tab with no session.`,
      [`Open a second tab and sign in as Admin A there. Open a third tab on **Admin settings → People**.`, `The second and third tabs show the portal. The first is left alone: still the sign-in page, with what you typed still in the box.`],
      [`In the second tab press your avatar → **Sign out**.`, `The sign-in page.`],
      [`Look at the third tab without touching it.`, `Within a few seconds it reloads by itself and shows the sign-in page, [[Log in to your account]]. The list of people is not left on it.`],
      [`Look at the first tab.`, `Untouched: it was not reloaded, the half-typed address is still in the box, and there is no [[Session Terminated]] notice on it.`],
    ],
    expect: `A tab that holds a session follows it when another tab signs out. A tab that holds none (a sign-in half typed, a sign-up form, a guest in a meeting) is never reloaded from under what is on it.`,
    why: `Signing out in one tab used to take the session from under the others, which went on showing the person's screens. And once that was put right, a tab with no session of its own was reloaded too, throwing away whatever was half filled in on it.`,
    caution: `The same holds when another tab signs in as somebody else: a tab that held the first person's session is reloaded, or, if it will not reload, loses its screens to the [[Session Terminated]] notice and sends nothing under the new person's session. That cannot be made by hand without signing out first, so it is not a step here. A tab with a call on the portal's phone is not reloaded either: OUT-10.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC).`,
  },
  {
    id: 'OUT-07', g: 'OUT', title: 'A session that ends takes the screens off the page', as: 'User B, and Admin A', min: 4,
    steps: [
      [`User B, in User B's own browser: open **Inbox → Fax** and open a conversation, so that fax numbers, names and document links are on the screen.`, `The conversation, with its faxes.`],
      [`Admin A: **Admin settings → People** → User B's **More** menu → **Sign out everywhere**, and confirm.`, `A message that User B has been signed out. Write down its words.`, 'o'],
      [`User B: click another conversation (or wait: the Fax tab asks the server again within half a minute).`, `The whole screen is replaced by a notice: [[Session Terminated]] and [[Your session has been terminated or has expired. Please click Okay to log in again.]] with **Okay**. Nothing of the Inbox is left behind it or under it: no fax number, no name and no conversation, not even dimmed.`],
      [`Before pressing anything, open the storage panel → **Local Storage** → this site.`, `No {{ucaas-public-token}}, and only the device entries listed in OUT-04: what was stored for User B has gone without waiting for **Okay**.`],
      [`Press **Okay**.`, `The sign-in page. Sign in as User B again.`],
    ],
    expect: `When a session ends under somebody the signed-in screens are gone at once, the notice stands in their place, and what was stored for the person is forgotten.`,
    why: `The notice used to be a dialog over whatever screen was open, on a half-transparent backdrop. Fax numbers, names and document links stayed readable until somebody pressed Okay, at a desk whose session had ended because nobody was there.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). A session that runs out by itself (the idle timeout) ends the same way; Sign out everywhere is used here because it does not have to be waited for.`,
  },
  {
    id: 'OUT-10', g: 'OUT', title: 'A session that ends during a call does not drop the call', as: 'User B on a call, and Admin A', min: 7,
    steps: [
      [`User B: from the portal's phone call a mobile, answer it, and keep the call up.`, `Two-way audio.`],
      `Admin A: **Admin settings → People** → User B's **More** menu → **Sign out everywhere**, and confirm.`,
      [`User B: keep talking and watch the screen. (If nothing changes within half a minute, click anything in the portal.)`, `The signed-in screens go and the notice [[Session Terminated]] takes their place, as in OUT-07. Under its sentence: [[Your call is still connected]] and [[You have been signed out, but the call has not been ended. You can sign in again when it is over.]] Then a strip with who the call is with (a name and the number, the number alone, or [[Unknown caller]]), a clock counting the call's minutes and seconds, and two buttons, **Mute** and **Hang up**. **Okay** cannot be pressed while the call is up. Audio still passes both ways.`],
      [`Press **Mute**, then **Unmute**.`, `While the microphone is off the button reads [[Unmute]] and the other party cannot hear you; then they can again.`],
      [`With the call still up, open the storage panel → **Local Storage** → this site.`, `No {{ucaas-public-token}}, and only the device entries of OUT-04: what was stored for User B went at once. Only the call was kept.`],
      [`Have somebody ring User B's number from another phone while the call is still up.`, `Nothing rings in the browser and nothing new is shown: once the session is over the portal's phone takes no new call and none can be dialled. Write down what the caller hears.`, 'o'],
      [`Press **Hang up**.`, `The call ends and the strip goes. **Okay** can now be pressed: press it, and you are on the sign-in page.`],
      [`Sign in as User B, start another call and, while it is up, press your avatar → **Sign out**.`, `In the menu, in place of the Sign out row: [[You are on a call. Signing out will end it.]] with **End the call and sign out** and **Stay signed in**. Nothing has been ended.`],
      [`Press **Stay signed in**. Then hang up the call yourself.`, `The menu is as it was, the call was not touched, and you are still signed in.`],
      [`If you can: with a call up in one tab, press **Sign out** in a second tab of the same browser.`, `The second tab signs out without asking, because the call is not in it. The tab with the call is not reloaded: its screens go, the same notice and strip take their place, and the call carries on until you hang up.`, 'o'],
    ],
    expect: `The end of a session never cuts a customer off in the middle of a sentence. The screens still go and what was stored is still forgotten at once; the call is the one thing left, with who it is with, how long it has run, Mute and Hang up; and Sign out pressed during a call asks first.`,
    why: `A session can end in the middle of a call for reasons the person on it did not cause: the token runs out, the account is signed out elsewhere, an idle rule fires, another tab signs out. Taking the signed-in screens off the page at that moment also stopped the portal's phone, and with it the call.`,
    caution: `Only a call on the portal's phone is kept. A video meeting, or a call started from Chat, runs inside the signed-in screens and still ends when they come off the page; Sign out asks first while you are in a meeting too. A call that is only ringing in when the session ends is refused: the screen it would have been answered on is gone.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). Needs a mobile to call, and a second phone for the sixth step.`,
  },
  {
    id: 'OUT-09', g: 'OUT', title: 'Nothing personal in the browser console', as: 'Admin A', min: 4,
    steps: [
      [`Open the browser's **Console** (F12, then **Console**; Firefox: **Web Console**), clear it and reload the portal. Use **Dashboard**, **Inbox → Fax** (open a received fax's PDF), **Numbers** and **Billing** for a few minutes.`, `On these screens the portal prints no line of the kinds log, info or debug at all: only warnings and errors can appear. (A line printed by a browser extension, or by the browser itself, does not count.)`],
      [`Read whatever warnings and errors there are.`, `None shows the signed-in person (an object with a name, an e-mail address or ids), a session token (the word Bearer followed by letters), the web address of a fax document (an address with /fax/ and a file name in it), or the body of a request.`],
      [`In the **Network** panel choose **Offline**, press the refresh button on a fax conversation, then go back online.`, `A failed request that is printed shows no Authorization header, and its {{data}}, where it sent a body, reads {{[removed]}}.`],
    ],
    expect: `The console of the published portal says nothing about who is signed in, carries no token and no document address, and has no log, info or debug line.`,
    why: `The portal's source has several hundred lines written to watch a response go by, and a response carries the request it answered, session token included. Five were printing the token on 2 October 2026.`,
    caution: `If a line does show a token or a person, do not paste it into the note: write the first few words of the line and the screen you were on, and tell the developer.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). Needs the browser's developer tools.`,
  },
  {
    id: 'OUT-02', g: 'OUT', title: 'A purchase note with nobody\'s name on it is thrown away', as: 'Admin A', min: 3, opt: true,
    steps: [
      `Signed in as Admin A, open the browser's console on the portal (F12, then Console).`,
      `Paste this one line, with NUMBER replaced by any United States number that is not on the account, and press Enter: {{localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 25 * 60000, isFax: true }]))}}`,
      [`Open **Numbers → All numbers**.`, `No strip above the table: no [[Fax · Not confirmed]] and no [[Fax · Setting up]].`],
      [`In the console paste {{localStorage.getItem('mcm.pendingNumberPurchases.v1')}} and press Enter.`, `{{null}}: the note has been removed.`],
    ],
    expect: `A note in the browser that does not say which person and company it was written for is not shown and is deleted.`,
    why: `The page used to read whatever note it found, whoever had left it there. Notes from the old purchase carry no name, are more than a day old, and go the same way.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). Needs the browser console. This plants a note in your own browser only; nothing is sent to the server.`,
  },
  {
    id: 'OUT-03', g: 'OUT', title: 'A planted note cannot move a fax line', as: 'Admin A', min: 4, opt: true,
    steps: [
      [`Open **Numbers → All numbers** and find the row of the test fax line (ending 9495).`, `Note who it belongs to, and copy its number as the row writes it.`],
      `In the console paste this line, with NUMBER replaced by that number, and press Enter: {{localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 60000, isFax: true, assignTo: { uuid: 'someone-else', name: 'Someone Else' } }]))}}`,
      [`Reload **Numbers → All numbers** and wait half a minute.`, `No strip above the table, no message saying the line was assigned, and the row of the test fax line belongs to the same person as before.`],
      [`In the console paste {{localStorage.getItem('mcm.pendingNumberPurchases.v1')}} and press Enter.`, `{{null}}.`],
    ],
    expect: `Nothing found in the browser's storage changes who receives a line's faxes.`,
    why: `The page used to hand an arrived fax line to whoever such a note named, without asking. It now reads a note only for the person it was written for, and even then only offers the change and asks first (OUT-11).`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). Needs the browser console.`,
  },
  {
    id: 'OUT-12', g: 'OUT', title: 'A purchase note of your own still shows its strip', as: 'Admin A', min: 4, opt: true,
    steps: [
      [`Open the browser's **Network** panel and reload the portal. Find the request named {{info}} and read two ids from its answer: your own ({{uuid}}, or {{user_info.uuid}}) and the company's ({{company_uuid}}, or {{company_info.uuid}}).`, `Two ids. They go into the console line below and nowhere else: not into a note.`],
      `In the console paste this one line, with NUMBER replaced by a United States number that is not on the account and the two ids put where it says, and press Enter: {{localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 25 * 60000, isFax: true, owner: { userUuid: 'YOUR-ID', companyUuid: 'COMPANY-ID' } }]))}}`,
      [`Open **Numbers → All numbers**.`, `A yellow strip above the table with the number, a badge [[Fax · Not confirmed]] and: [[We could not confirm this order. It was placed 25 minutes ago and the number is still not in your inventory. Your card may have been charged. Do not buy this number again - contact support and quote]] the number [[, and they will find the order.]] It does not say the card was not charged, and it does not say "cancelled".`],
      [`Paste the line again with {{Date.now() - 60000}} in place of {{Date.now() - 25 * 60000}}, and reload.`, `A blue strip with a badge [[Fax · Setting up]] and: [[Payment authorized. This number is being set up - it should appear in the list below on its own, usually within a minute.]] Ten minutes after its start time it turns into the yellow strip.`],
      [`Press the cross on the strip, and reload.`, `The strip goes and does not come back.`],
    ],
    expect: `A note that names the signed-in person and their company, and is less than a day old, is read, and its strip claims nothing it cannot know about the card.`,
    why: `The strip once said "your card is not charged" about an order whose card had been charged; somebody reading that buys the number again.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC): before it the strip is drawn for a note with no owner too. Needs the browser's developer tools. Nothing in this release writes such a note; the strip is kept for a purchase that needs one again.`,
  },
  {
    id: 'OUT-11', g: 'OUT', title: 'A note of your own offers the line, and asks before it moves', as: 'Admin A', min: 6, opt: true,
    steps: [
      [`Read your own id and the company's as in OUT-12, and User B's id from the answer to the People list's request (it is beside User B's name).`, `Three ids, for the console line only.`],
      [`**Numbers** → L2 → **Reassign fax line** → [[Nobody — take it off User B and leave it unassigned]] → **Reassign fax line**.`, `L2 belongs to nobody.`],
      `In the console paste this one line and press Enter, with the three ids put where it says and NUMBER replaced by L2 written another way than Numbers writes it (a space after the +1, brackets round the area code): {{localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 60000, isFax: true, owner: { userUuid: 'YOUR-ID', companyUuid: 'COMPANY-ID' }, assignTo: { uuid: 'USER-B-ID', name: 'anyone' } }]))}}`,
      [`Open **Numbers → All numbers** and wait a minute.`, `A strip above the table with L2 written as Numbers writes it (not as you typed it) and [[Fax · Arrived]]: [[This fax line has arrived. A note in this browser says it was ordered for User B. It is not assigned to anyone yet. Nothing has been changed.]] The name is the one the server has for User B, not the word "anyone" from the note. The line is still nobody's.`],
      [`Press **Give it to User B…**.`, `A question [[Give L2 to User B?]]: [[A note in this browser says fax line L2 was ordered for User B. If you go ahead, faxes sent to L2 will arrive in User B's Inbox from now on. Nothing changes unless you confirm.]] with **Leave it as it is** and **Give the line to User B**. The number in the question is written as the server lists it, not as the note wrote it.`],
      [`Press **Leave it as it is**.`, `The question closes, the strip is still there, and the line is still nobody's.`],
      [`Press **Give it to User B…** again, then **Give the line to User B**.`, `L2 is User B's fax line again, the strip goes, and in the console {{localStorage.getItem('mcm.pendingNumberPurchases.v1')}} answers {{null}}.`],
    ],
    expect: `A note that is the signed-in person's own only offers the change, names the number and the person as the server has them, and changes nothing until it is confirmed.`,
    why: `A note is something found in the browser, not something the server said. The page used to act on it; now it asks, and shows nothing the note wrote.`,
    caution: `This takes L2 off User B for a few minutes. Finish the case, or give L2 back with **Reassign fax line**, before User B needs the line.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC). ADD-02 passed (L2 exists). Needs the browser's developer tools.`,
  },

  /* ------------------------------------------------ Nothing else broke */
  {
    id: 'REG-01', g: 'REG', title: 'A voice call in the browser, both ways', as: 'Admin A', min: 3,
    steps: [
      [`From the portal's phone, call a mobile and speak both ways.`, `Two-way audio.`],
      [`From the mobile, call your portal number and answer it in the browser.`, `Two-way audio.`],
      [`Open the call history.`, `Both calls are listed.`],
    ],
    expect: `Calls connect both ways, carry audio both ways, and are in the history.`,
    why: `The fax work touched the same number tables the phone uses.`,
  },
  {
    id: 'REG-02', g: 'REG', title: 'Buy a voice number: the amount is the server\'s', as: 'Admin A', min: 3, flags: ['pay'],
    steps: [
      [`**Numbers → All numbers** → **Add number**. Give it a name ([[Enter DID Name]]), choose a location, number type and area, click one local number under [[Choose your number]] and press **Next**. Write the number in this case's note as Call number X.`, `[[Bill Details]], with a table headed [[Billing Period]], [[Number]], [[Type]] and [[Amount]].`],
      [`Read the [[Order Summary]].`, `[[Prorated Charge for 1 DID:]], [[Total due today:]] and [[Then $…/month, starting …]]. Check the first by hand as in LIC-03: the monthly price ÷ the days in the period × the days left, to the cent. Write [[Total due today:]] and the monthly price in the note. The server quoted both; nothing in the portal holds a price.`],
      [`Press **Pay**; in the checkout ([[Select and add your payment information]]) choose the card; the button reads [[Pay $… due today]] with exactly the Total due today; press it once.`, `A green message that ends [[was charged today. From the next period it is]] and the monthly price [[a month.]] The first figure is the Total due today, the second the monthly price. The number appears in the table without a [[FAX]] badge; it may be set up for a minute first. Write down the whole message.`, 'o'],
    ],
    expect: `The purchase completes, what is charged is the amount the screen said, and the number is not a fax line.`,
    why: `Until round 3 the server charged whatever amount the browser sent, and kept it as the number's monthly cost, so a number bought late in a period renewed for a fraction of its price.`,
    caution: `This is the third real payment of the run, and it leaves a number on the account that is billed each month until it is released. The CAL group releases it. If the checkout says [[This order costs $… today, not $…. Nothing has been charged. The amount below is now the right one - pay again to go ahead.]], the server worked out another amount than the screen had and took nothing: the button now carries the server's amount. Press it once more, and write both amounts in the note.`,
  },
  {
    id: 'REG-03', g: 'REG', title: 'Assign and unassign a voice number', as: 'Admin A', min: 3,
    steps: [
      [`Assign an unassigned voice number to a person, then take it off them again.`, `Both work as before.`, 'o'],
      [`If you have an admin of a different company: signed in as them, try to unassign a number of the test company, and to give it to one of their own people.`, `Both are refused, exactly as for a number that does not exist: since round 3 every number route looks inside the caller's own company. If one works, give the number back at once and record Fail. (Skip this step, and say so, if you have no such login.)`, 'o'],
    ],
    expect: `Voice numbers are assigned and unassigned as before, and never across companies.`,
    why: `The rule that keeps one company's numbers away from another's was rewritten for fax.`,
  },
  {
    id: 'REG-04', g: 'REG', title: 'Sign-up reaches the payment screen', as: 'Nobody (a private window)', min: 3,
    steps: [
      [`In a private window open https://695.mycountrymobile.com/get-started and go through the steps up to the payment screen.`, `Local numbers only are offered; fax is not mentioned.`, 'o'],
      `Stop at the payment screen. Do not pay.`,
    ],
    expect: `Sign-up still works up to payment and offers no fax number.`,
    why: `Sign-up used to share the number order that fax was removed from.`,
  },
  {
    id: 'REG-05', g: 'REG', title: 'The Billing pages', as: 'Admin A', min: 1,
    steps: [
      [`Open **Billing** and each of its sections in turn.`, `Each renders. Fax is not described anywhere as "Not built yet".`],
    ],
    expect: `Billing draws completely and speaks of fax as a product that exists.`,
    why: `An earlier Billing page said fax was not built.`,
  },
  {
    id: 'REG-06', g: 'REG', title: 'The look of the main pages', as: 'Admin A', min: 4,
    steps: [
      [`Open Dashboard, Inbox, People, Numbers, Billing and Campaigns.`, `All look as they did before: no unstyled text, no missing spacing or colours.`],
      [`Start a video meeting, alone or with as many people as you can gather.`, `It starts and everybody can see and hear. The video start window, whiteboard and captions were changed in the same build, not by the fax work, so they will not look "as before": report anything cut off or broken.`, 'o'],
      [`Open the Pricing page and its AI agents tab.`, `The AI agent band is laid out and styled.`],
      [`Look at the sign-in page (in the browser you signed out of).`, `It looks as before.`],
    ],
    expect: `No page has lost its styling.`,
    why: `This release ships a smaller stylesheet; anything it dropped by mistake shows here.`,
  },
  {
    id: 'REG-07', g: 'REG', title: 'Text messages still work', as: 'Admin A, with a mobile', min: 4,
    steps: [
      [`Open **Dashboard**.`, `The SMS graph loads.`],
      [`Open the SMS brand and campaign screens.`, `They load.`, 'o'],
      [`**Inbox → SMS / MMS**: send a text to a mobile.`, `It appears in the conversation.`],
      [`Reply from the mobile.`, `The reply appears. You are still signed in.`],
    ],
    expect: `Texts go out and come in, and none of these pages signs you out.`,
    why: `The SMS service was repaired on 1 October after five days without its database, and the fax module lives inside it.`,
  },
  {
    id: 'REG-08', g: 'REG', title: 'No unexpected sign-out', as: 'Admin A and User B', min: 1,
    steps: [
      [`Leave **Inbox** open for 15 minutes at some point in the run, switching between **SMS / MMS** and **Fax** now and then.`, `You are not sent to the sign-in page.`],
      [`At the end of the run, think back over the whole of it.`, `Neither Admin A nor User B was signed out at any time, apart from the sign-outs the Sign-out group itself makes (OUT-01, OUT-04 to OUT-08, OUT-10).`],
    ],
    expect: `A whole run of ordinary use without being signed out by anything but a case that means to.`,
    why: `Until 1 October opening the Inbox could sign a person out.`,
  },

  /* ------------------------------------------ Call numbers: price and release */
  {
    id: 'CAL-01', g: 'CAL', title: 'The number keeps the monthly price', as: 'Admin A', min: 1,
    steps: [
      [`**Billing → Licences & resources**, tab **Numbers**: find the row of Call number X (the number REG-02 bought).`, `[[DID Cost ($)]] shows the monthly price, the second figure in REG-02's message, with [[Paid]]: not the smaller amount charged on the day. This is what every renewal will charge. A fax line's row in the same table says [[Billed with its fax licence]] instead of a price.`],
    ],
    expect: `What the number renews at is its package's monthly price, not the prorated first charge.`,
    why: `The prorated first charge used to be stored as the monthly cost, so a number bought on the last days of a period renewed for almost nothing.`,
    needs: `REG-02 passed (the number is on the account).`,
  },
  {
    id: 'CAL-02', g: 'CAL', title: 'Release a call number that is assigned', as: 'Admin A', min: 2,
    steps: [
      [`**Admin settings → People** → User B's **More** menu → **Assign a number**: give X to User B.`, `X is User B's number.`],
      [`**Numbers → All numbers** → X's round buttons → **Release Number**.`, `A dialog [[Release number]]: [[Release X? It stops working straight away: it is taken off whoever has it, loses its call handling and is nobody’s caller ID. For 30 days it can be brought back from Numbers › Released — unassigned and with no call handling. After 30 days it cannot be brought back.]] Nothing asks you to unassign it first. The 30 is the server's figure.`],
      [`Press **Release number**.`, `[[Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back.]] X leaves **All numbers**.`],
      [`**Directory → People**: look at User B.`, `X is no longer their number, and is not their caller ID.`],
    ],
    expect: `A call number is taken out of service at once, off whoever held it, whether or not it was assigned or routed.`,
    why: `Until round 3 a release terminated the number at the carrier and then marked the wrong row, so the number was gone at the carrier and still on the account, assigned and renewed.`,
    needs: `CAL-01 done.`,
  },
  {
    id: 'CAL-03', g: 'CAL', title: 'The Released panel and Bring back', as: 'Admin A', min: 2,
    steps: [
      [`**Numbers → Released**. Open the same page in a second browser tab as well, and leave that tab alone.`, `Above the table a panel [[Can still be brought back]]: [[A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back.]] The row of X: [[Number]], [[Label]], [[Time left to bring it back]] reading [[30 days left]] (or 29: the server's count) and a **Bring back** button. No date on which the carrier gets the number.`],
      [`In the first tab press **Bring back** on X.`, `The button reads [[Bringing back…]] for a moment. Then a green message in the server's own words: [[… is back on the account. It is unassigned and has no forwarding; set those up again from Numbers.]] X leaves the panel.`],
      [`**Numbers → All numbers**.`, `X is back, assigned to nobody and carrying [[Not routed]]. User B does not have it again.`],
    ],
    expect: `Inside the time the server allows, a released call number comes back, unassigned and with no call handling.`,
    why: `Release is easy to press by mistake, and the dialog now promises a way back.`,
    needs: `CAL-02 passed.`,
  },
  {
    id: 'CAL-04', g: 'CAL', title: 'A stale list is refused, and X is released again', as: 'Admin A', min: 2,
    steps: [
      [`In the second tab, whose list is out of date, press **Bring back** on X.`, `A red message, the server's sentence: [[That number is not waiting to be released, or its 30 days are over and it can no longer be brought back.]] The row goes when the list is read again. X is still on the account.`],
      [`Release X again, as in CAL-02 (there is nothing to assign this time), and leave it released.`, `X is in the panel [[Can still be brought back]] and not in **All numbers**.`],
    ],
    expect: `A bring-back that cannot work is refused in the server's words and never claims the number is back.`,
    why: `The server now asks the carrier first, so that a number the carrier has let go is not shown, and billed, as if it were live.`,
    caution: `Three other refusals cannot be made by hand: [[The carrier no longer has this number, so it cannot be brought back.]]; [[This number has been given out again, or returned to stock, since it was released, so it cannot be brought back.]]; and [[This number could not be checked with the carrier just now, so it was not brought back. Nothing was changed. Please try again in a moment.]] After the first two the row goes; after the third it stays, so that it can be tried again. If one ever shows, write it in the note.`,
    needs: `CAL-03 passed, with the second tab still open.`,
  },
  {
    id: 'CAL-05', g: 'CAL', title: 'A seat with no included number left is not given a free one', as: 'Admin A', min: 3, opt: true,
    steps: [
      [`**Admin settings → People** → that person's **More** menu → **Assign a number**. Turn **Choose From Inventory** off (if the dialog has no such switch it offers only numbers the company owns: record Blocked for that person). Choose a country, a state, an area code, a number group and a number, and press **Assign Number**.`, `A red box beside that person: [[… was not given a number.]], the server's sentence [[This seat has no included number left. Buy a number for it instead.]], and [[Nothing else about them has changed. Give them a number the company already owns with Choose From Inventory, or buy one in Numbers.]] The words **buy one in Numbers** lead to **Numbers → All numbers**.`],
      [`Look at the person in **People**.`, `Unchanged: no number was assigned, and nothing says one was. A green [[Number assigned.]] for that person is a Fail.`],
    ],
    expect: `A new number is ordered with no payment only for a seat that still has its included number. Anybody else is refused in words that say what to do instead, and is left exactly as they were.`,
    why: `The route that gives a person a new number orders it at the carrier and takes no payment. Until round 3 anybody who could assign numbers could order as many as they liked, free.`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC); before it the same sentence is a red message and nothing more. Needs a person whose seat has no included number left (the operator can name one), and the operator's word that INCLUDED_NUMBER_MODE=report is not set: in that mode the number is ordered instead.`,
    caution: `If nobody answers (the connection drops, or something in front of the server gives up waiting), the dialog says [[No answer from the server. Check People before trying again.]] It does not say that a number was or was not given, it does not offer the same press again, and where several people were being asked for it does not send the rest. A tester cannot force this. If you see it, look at the person in People before you assign again: the number may have been ordered.`,
  },
  {
    id: 'CAL-06', g: 'CAL', title: 'Adding a person whose seat has no included number', as: 'Admin A', min: 3, opt: true,
    steps: [
      [`**Admin settings → People** → **Add people**: fill in one person, with an e-mail address you can read, and press **Add 1 person**.`, `A notice [[Person added]]: [[They can sign in now, but they have no phone number yet.]]`],
      [`Read the rest of the notice.`, `Where the new seat has no included number left: the person's name, then [[: this seat has no included number left, so a new one cannot be given here. Buy a number in Numbers, or give them one the company already owns.]], with **Go to Numbers** and **Do it later**, and no **Assign a number now**. Where the seat has one, or the server did not say: [[Calls to them will not connect until one is assigned.]] and **Assign a number now** (going on orders a real number at no charge, or is refused as in CAL-05: press **Do it later** unless that is wanted). Write down which you saw.`, 'o'],
      [`Open **People**.`, `The person is in the list either way: being refused a number does not undo adding them.`],
      `Remove the person again if they were added only for this case.`,
    ],
    expect: `The person is added whatever happens to the number, nobody refused is said to have been given one, and a step that would be refused is not offered.`,
    why: `Most seats have no included number left. The wizard used to offer every new person a free number and then answer "Partial success", which names nobody.`,
    caution: `This adds a real person, who is sent an invitation, and it needs a spare seat: if the wizard asks for a card, stop. If you go on to **Assign a number now** and nobody answers, the dialog says [[No answer from the server. Check People before trying again.]] and asks for nobody else: look at People before trying again (CAL-05).`,
    needs: `Not live yet: needs portal security (the portal published after 2 October 2026, 16:00 UTC).`,
  },

  /* --------------------------------------------- Back office (super admin) */
  {
    id: 'BO-01', g: 'BO', title: 'The Plans list says what each plan is', as: 'Back office (super admin)', min: 3,
    steps: [
      [`Back office: open **Plans**.`, `Two views, **All plans** and **Pricing page**, and beside them a count: [[… plans · … active · … deactivated · … on the pricing page]].`],
      [`Read the badges on each plan.`, `Each plan carries [[Active]] or [[Deactivated]]; then [[On the pricing page]], or [[Not shown]] followed by a colon and the reason ([[deactivated]], [[hidden]] or [[no price]]); then [[Fax rate card]] or [[No fax rate card]]. Hover over a [[Not shown]] badge: a sentence beginning [[Not shown because]].`],
      [`Read the other columns.`, `[[Product line]]; [[Price]], monthly and annual, or words where there is no figure ([[not set]], [[Free]], [[Quoted]]), never a 0 standing for no price; [[Seats]]; [[Companies on it]]; and [[Add-ons]], which counts in one line how the plan sells the add-ons: so many included, so many own price, so many at the add-on's price, so many not sold.`],
      [`Use the filters **Status**, **Pricing page**, **Product line** and **Fax rate card**, then press **Clear filters**.`, `Each narrows the list as it says. A choice with nothing in it says [[No plan matches these filters.]]`],
    ],
    expect: `At a glance: which plans are active, which the public pricing page shows and, for one it does not, why not.`,
    why: `The provider's administrator could not see, on the screens that existed, which plans were on sale or on the pricing page; they found out from a customer.`,
    needs: `Back-office sign-in. This case only reads.`,
  },
  {
    id: 'BO-02', g: 'BO', title: 'The Pricing page view matches the public pricing page', as: 'Back office (super admin), and a private window', min: 3,
    steps: [
      [`Back office: **Plans** → **Pricing page**.`, `A block for each product line, with [[… on the page · … not shown]] beside its name. In each block the plans the public page shows, as cards in the page's own order ([[Card 1]], [[Card 2]] and so on), each with [[Monthly]], [[Annual]] and [[Seats]]; and under them, headed [[Not on the page]], the plans it does not show, each with the badge that says why.`],
      [`In a private window open https://695.mycountrymobile.com/pricing and choose the tab of one product line.`, `The same plans as that line's cards, in the same order, at the same prices. A plan listed under [[Not on the page]] is not there.`],
      [`Back in the view, read the notes beside the Contact centre and the AI agents lines.`, `[[The public portal has no tab for the Contact centre line, so it never shows a plan on this line - whatever is set here.]] and [[The public portal never prints a price on the AI agents line: its cards say the plan is priced on a quote.]] Those two differences are the portal's own, and the view says so.`],
    ],
    expect: `What the administrator is shown as "on the pricing page" is what a visitor is shown.`,
    why: `A screen that says a plan is on sale when the public page hides it, or the other way round, is worse than no screen.`,
    needs: `Back-office sign-in. This case only reads.`,
  },
  {
    id: 'BO-03', g: 'BO', title: 'A company can be moved to each of the three main plans, and History shows it', as: 'Back office (super admin), then Admin A', min: 6,
    steps: [
      [`Back office: **Companies**, find the test company, open the menu at the end of its row and choose **Manage**.`, `A panel [[Manage Company]] with the company's name, its plan, seats, end date and wallet, and the tabs **Status**, **Plan**, **Validity**, **Funds** and **History**. Write the plan and the seats in this case's note: the last move puts them back.`],
      [`Open **Plan**.`, `Every plan, by product line, each with the badges of BO-01; the company's own is marked [[Current plan]]. Deactivated plans are listed only once **Show deactivated plans** is ticked.`],
      [`Choose one of Starter, Professional and Ultimate that the company is not on.`, `[[What this change does]], a sentence for each thing it touches: [[When]] ([[At once: the company is on the new plan, with its seats and its features, as soon as you confirm. It is not held for the renewal.]]); [[Now]] (nothing is charged and nothing is refunded); [[Price]] (what the company pays from its next renewal); [[Add-ons it holds]] ([[They stay held, at the price each was bought at. From the next renewal one the new plan includes costs nothing; one the new plan does not sell stays held and goes on renewing, and no more of it can be bought.]]); [[What they switched on]]; and [[A change it has waiting]].`],
      [`Type a reason of three letters or more in [[Reason]], press **Change plan**, read the question and press **Change plan** again.`, `The question reads [[Move … to … with … seats, at once?]] Afterwards the panel names the new plan. If the server refuses, its sentence is shown beside the plan, after [[The server refused this change:]] and before [[Nothing was changed.]]: record Fail and write the sentence down.`],
      [`Move the company to the other two of Starter, Professional and Ultimate in the same way, and finish by moving it back to the plan and the seats you wrote down.`, `Each move is made, and none is refused.`],
      [`Open **History**.`, `One entry for each move: [[Plan changed]], the plan's name and the seats, the address of the administrator who did it, and your reason.`],
      [`Admin A: reload **Billing → Plan** in the portal.`, `The plan named there is the one you finished on.`],
    ],
    expect: `The back office can move a company onto each of the three plans most companies are on, says beforehand what the move does, and keeps a record of who did it and why.`,
    why: `Those three plans were refused by the back office until 2 October 2026: their ids have the shape of an id the server checks for and are not one, so "must be a valid GUID" was the answer to every move.`,
    caution: `Each move is immediate. The test company's features become the new plan's, and from its next renewal it pays the plan's price as it stands today: moving it back does not bring back a price it had agreed earlier. Nothing is charged or refunded by a move. Use the test company only, and do not leave it on a plan with [[No fax rate card]], on which fax cannot be sent.`,
    needs: `Back-office sign-in. Run it after the fax groups, so that a plan change does not land in the middle of them.`,
  },
  {
    id: 'BO-04', g: 'BO', title: 'How a plan sells an add-on is set in the back office and shows at once', as: 'Back office (super admin), and a private window', min: 5, flags: ['set'],
    steps: [
      [`Back office: **Add-ons** → the fax row's menu → **Edit** → [[On each plan]].`, `[[Every plan sells this add-on at the add-on's own price unless it is given another choice here: Included, Not sold, or its own price.]] Under it every plan, by product line, each with its badges and three choices, **Add-on**, **Included** and **Not sold**; and for **Add-on** a box [[Own price $]], empty for the add-on's own price. For the fax add-on a plan without a fax rate card is marked [[Cannot send fax]]. Above the list: [[The per-plan settings are as they are stored. Saving sends them back unchanged.]]`],
      [`Choose a plan that is on the pricing page and has no company on it, if there is one (the Plans list says [[No company]]); otherwise a plan other than the test company's. Write down its choice, set it to **Not sold** and press **Update add-on**.`, `Saved. No plan is refused, whichever it is: Starter, Professional and Ultimate can be set like any other.`],
      [`In a private window open https://695.mycountrymobile.com/pricing, that plan's product tab, **Compare features**, the section [[Add-ons]].`, `The fax row reads a dash in that plan's column, at once.`],
      [`Back office: set the same plan to **Included**, press **Update add-on**, and reload the pricing page. Then **Add-on** with a price of your own in [[Own price $]], and reload again.`, `[[Included]] in that plan's column; then your price, ending [[a month]]. Each shows at once.`],
      [`Back office: put the plan back to the choice you wrote down (for no setting: **Add-on** with an empty [[Own price $]]) and press **Update add-on**. Reload the pricing page.`, `The column reads as it did before you started.`],
    ],
    expect: `The per-plan table sets Included, Add-on at the plan's own price, or Not sold, on any plan, and the public pricing page follows each change at once.`,
    why: `What is set here is what every company on that plan is sold. When a change bites is fixed: at once for the pricing page and for anything bought from now on; a company that already holds the add-on goes on being charged the price on its own row at each renewal, whatever is set here, except Included, which costs it nothing from its next renewal; and Not sold stops further purchases at once and takes nothing away from what is held. The tenant's side of "at once" is PS-04 to PS-10. The renewal half cannot be seen in a run.`,
    caution: `While the plan is changed, every company on it is sold fax as you have set it. Choose a plan with no company on it if you can, and do not stop before the last step.`,
    needs: `Back-office sign-in.`,
  },
  {
    id: 'BO-05', g: 'BO', title: 'Number stock: pages, scrolls in its own box, and says what each number is', as: 'Back office (super admin)', min: 3,
    steps: [
      [`Back office: open **Number Stock**.`, `A page headed [[Number stock]], with totals ([[Sold, in use]], [[Not in use]], [[Expired]], [[Released]] and [[Carrier cost]]), a search box ([[Number or company]]), choices for the region, the number type and the state, and a table with the columns [[Number]], [[What it is]], [[Fax line]], [[Type]], [[Where]] and [[Per month]].`],
      [`Read the column [[What it is]] on several rows.`, `Each number says what it is, in words: [[On the shelf]], [[Held]], [[Being ordered]], [[Sold to]] and the company's name, [[Released — not for sale]], [[Expired — not for sale]] or [[Failed]]. A number that is a fax line carries [[Fax line]] in its own column.`],
      [`Scroll with the pointer over the table. Then change **Rows** at the foot, and use the two arrows beside [[Page … of …]].`, `The rows scroll inside the table's own box, under a heading row that stays in place; the page itself does not scroll. The foot says which rows are shown, and the arrows turn the page without the table jumping.`],
      [`Type two or more digits of a number you know into the search box, then narrow the window to phone width.`, `The list narrows to matching numbers once you stop typing. At phone width the totals and the choices wrap, and the table still scrolls inside its own box: the page does not scroll sideways.`],
    ],
    expect: `The screen can be used at any width, and nobody has to guess what state a number is in.`,
    why: `The screen before this one did not fit a narrow window and stuttered, and a stock number said only a status code.`,
    needs: `Back-office sign-in. This case only reads.`,
  },
  {
    id: 'BO-06', g: 'BO', title: 'Fax Lines: which company holds each fax number, whose it is, and its pages', as: 'Back office (super admin)', min: 4,
    steps: [
      [`Back office: open **Fax Lines**.`, `A page headed [[Fax lines]] and a table with the columns [[Fax number]], [[Company]], [[Belongs to]], [[Added]], [[Licence]], [[Pages this month]], [[State]] and [[The carrier says]]. Under the table a sentence saying how many pages each line includes a month.`],
      [`Find the test company's lines: type the company's name into the search box.`, `The test fax line (ending 9495), L2 and L3. Each row has the company's name, which opens its Plan Details; the person the line belongs to, or [[Nobody]]; the licence behind it (its price and its status, or [[No licence]], or [[None now]] for a line that has been released); and [[… of … included pages used]] for this month.`],
      [`Compare L2's pages with **Billing → Licences & resources → Fax** in the portal, as Admin A.`, `The same count of pages used, and the same pages beyond the allowance, as MON-10 left.`],
      [`Read L3's [[State]], then choose **Released, waiting** in the state list.`, `L3 reads [[Released, waiting]] and the days it has left; the live lines read [[Live]]. With the choice made, only released lines are listed.`],
      [`Press **Ask the carrier** on one live line.`, `What the carrier says about that number: whether it lists it, its status, and the application it is on. Write it down. This only asks; it changes nothing.`, 'o'],
    ],
    expect: `Every fax line on the platform is listed with its company, its owner, its licence and its pages, and never a document, a file name or anything a fax contains.`,
    why: `The back office showed no fax number at all. Somebody answering a customer's question about a fax bill had no screen to answer it from.`,
    needs: `Back-office sign-in, and ADD-02, ADD-04 and NUM-08 passed (L2 live, L3 released). This case only reads.`,
  },
  {
    id: 'BO-07', g: 'BO', title: 'Plan Details: what a company holds, and its next bill', as: 'Back office (super admin), then Admin A', min: 3,
    steps: [
      [`Back office: **Companies** → the menu at the end of the test company's row → **View**, then **Plan Details** in the company's own menu.`, `[[Plan details]]: [[What this company is on, what it holds and what it will be billed next. To change its plan, use Manage on the Companies list.]] Cards headed [[The plan and its terms]], [[What it holds]], [[Next bill]] (marked [[before tax]]), [[Recent administrator actions]] and [[Fax lines]]; and [[Waiting]] only when a plan change or a cancellation is waiting.`],
      [`Read [[What it holds]].`, `A line for each add-on the company holds, under [[Add-on]], [[Quantity]], [[Price]], [[Status]] and [[Ends on]]: its fax licences, each at the price it was bought at, and the one stopped in NUM-08 with the day it ends.`],
      [`Read [[Next bill]] beside **Billing → Plan → Next Billing** in the portal, as Admin A.`, `The same plan amount, the same add-on lines and the same total, before tax: both screens print one answer of the server's. A part that could not be worked out is said in words on both, never as 0.`],
      [`Read [[Recent administrator actions]].`, `The plan moves of BO-03, each with who made it.`],
    ],
    expect: `One screen says what a company is on, what it holds and what it will next be billed, and it agrees with what the company itself is shown.`,
    why: `Nothing in the back office showed what a company holds; an administrator asked to explain a bill had to ask the customer for a screenshot.`,
    needs: `Back-office sign-in. Best after BO-03 and LIC-07. This case only reads.`,
  },
  {
    id: 'BO-08', g: 'BO', title: 'Add-ons by plan: every plan against every add-on', as: 'Back office (super admin)', min: 3,
    steps: [
      [`Back office: **Add-ons** → the tab **Add-ons by plan**.`, `At the top, three lines: [[A change takes effect at once for the pricing page and for anything bought from now on.]] [[A company that already holds the add-on goes on being charged the price on its own row at each renewal, whatever is set here - except Included, which costs it nothing from its next renewal.]] [[Not sold stops further purchases at once and takes nothing away from what is held.]] Under them a grid: a row for each plan, by product line, a column for each add-on, and in each cell the choices **Add-on**, **Included** and **Not sold**. Beside the filters: [[… of … plans by … add-ons. Nothing is changed.]]`],
      [`Change one cell and do not save.`, `[[1 cell changed and not saved.]] In the cell: [[Not saved - stored:]] and what is stored. The button reads **Save 1 change**, and **Discard changes** appears.`],
      [`Press the tab **Add-ons**.`, `A question before you leave: [[1 add-on setting is changed and not saved. Leave without saving it?]] Stay on the grid.`],
      [`Press **Discard changes**.`, `[[Nothing is changed.]] again. Nothing was saved.`],
    ],
    expect: `The same settings as the add-on form, the other way round, with what a change does and when written above them, and no change lost or saved by accident.`,
    why: `Setting one add-on across every plan, or one plan across every add-on, meant opening a form for each.`,
    needs: `Not live yet: needs the back office install of 2 Oct evening (SET-04 says whether it has been made). Until then **Add-ons** has no such tab: leave as Not run.`,
  },
  {
    id: 'BO-09', g: 'BO', title: 'The lists fill the window, and the forms open above the navigation', as: 'Back office (super admin)', min: 3,
    steps: [
      [`Back office, in a window about 1280 wide and 800 high: **Number Stock**, then **Fax Lines**.`, `The table fills the window below the totals, with about nine rows in view where the earlier build showed four. On Number Stock the totals are one compact line, and **Stock by region** is a button in the heading that opens the list of regions only when pressed.`, 'o'],
      [`**Add-ons** → a row's menu → **Edit**; then **Plans** → a plan's menu → **Edit**.`, `Each form opens above the navigation, over a dimmed page, and is never wider than the window. Its left-hand fields are not covered by the navigation, and every control can be reached at laptop width.`],
      [`Narrow the window on the **Plans** and **Add-ons** lists.`, `The name column and the menu at the end of the row stay on screen while the columns between them scroll.`],
    ],
    expect: `Nothing on these screens is cut off or covered at laptop width.`,
    why: `In the afternoon's install the navigation covered the left-hand fields of the add-on form on a laptop, and the stock table showed four rows of a long list.`,
    needs: `Not live yet: needs the back office install of 2 Oct evening (SET-04 says whether it has been made).`,
  },
  {
    id: 'BO-10', g: 'BO', title: 'A fax licence the plan includes says so on Fax Lines', as: 'Back office (super admin)', min: 2, opt: true,
    steps: [
      [`While the test company's plan includes fax (between PS-06 and PS-11): back office → **Fax Lines**, the test company's lines.`, `The [[Licence]] column reads [[Included with the plan — no charge]] for a line whose licence the plan includes; the price stored on the licence is a note beside it, never printed as the price charged.`],
      [`On a row whose carrier id is not on record, look at [[The carrier says]].`, `**Ask the carrier** is still offered, with a note beside it that no carrier id is on record.`, 'o'],
    ],
    expect: `An included licence is not shown as a charge, and a figure the server could not read is said as "could not be read", not as none.`,
    why: `An included licence is stored at the list price and renewed at nothing; printing the stored price told an administrator the company was being charged for it.`,
    needs: `Not live yet: needs the second back-office API round, and the back office install of 2 Oct evening (SET-04 says whether each is in). Run it inside PS-06 to PS-11, or set the plan to Included again and put it back with PS-11.`,
  },

  /* --------------------------------------------------- Operator checks */
  {
    id: 'OPS-01', g: 'OPS', title: 'Stripe shows exactly the payments that were made', as: 'Operator (Stripe dashboard)', min: 3, flags: ['op'],
    steps: [
      [`Read-only. In the Stripe dashboard find the payment made in LIC-04.`, `One payment, equal to that case's [[Total today]] to the cent.`],
      [`Look for a payment at the time of ADD-02.`, `None: a line added on a spare licence is not a payment.`],
      [`Find the payment made in ADD-04.`, `One payment, equal to that case's [[Total today]].`],
      [`If REG-02 was run, find its payment.`, `One payment for the voice number, equal to the [[Total due today:]] you wrote down in REG-02 and to the first figure of its message: since round 3 it is the server's own amount, not the monthly price and not whatever the browser sent.`],
      [`If PRM-02 was run, look for a payment at its time.`, `None: the purchase was refused before any money moved.`],
    ],
    expect: `Two fax payments (and the voice number's, if bought), each matching what the screen said, and no others.`,
    why: `The live Stripe account is real money; an extra or a missing payment is a refund or a loss.`,
    needs: `After LIC-04 and ADD-04.`,
  },
  {
    id: 'OPS-02', g: 'OPS', title: 'Signing out reached the server', as: 'Operator (shell)', min: 3, flags: ['op'],
    steps: [
      `Read-only. Before OUT-01 run: {{grep -c '/api/logout' /var/www/prod/default-api/logs/requests-$(date -u +%F).log}}`,
      [`Run it again after OUT-01.`, `The count went up by one at the sign-out.`],
      [`Not read-only (sends one request, changes nothing): repeat any request with the token copied before OUT-01.`, `Refused: the old session is no longer accepted.`, 'o'],
    ],
    expect: `The server was told about the sign-out and refuses the old session.`,
    why: `A session that only the browser forgot can still be used by anybody who copied it.`,
  },
  {
    id: 'OPS-03', g: 'OPS', title: 'The card secret is hidden in the request log', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Read-only. After LIC-04 run: {{grep '_secret_' /var/www/prod/default-api/logs/requests-$(date -u +%F).log | tail -3}}`, `What follows {{_secret_}} is {{*****}}, never letters and digits.`],
      `Do not paste the command's output into the note, whatever it shows.`,
    ],
    expect: `No payment secret is readable in the log.`,
    why: `The log used to hold the secret that lets anybody finish somebody else's payment.`,
  },
  {
    id: 'OPS-04', g: 'OPS', title: 'Nothing new in the error logs', as: 'Operator (shell)', min: 3, flags: ['op'],
    steps: [
      [`Read-only: {{grep -c 'Unauthorized internal request' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log}}`, `No new lines since the fix on 1 October.`, 'o'],
      [`Read-only: {{tail -50 ~/.pm2/logs/default-api-error.log}}`, `No kind of error that was not there before the run.`, 'o'],
    ],
    expect: `The run produced no new kind of error on the server.`,
    why: `A screen can look right while the server logs a failure behind it.`,
    needs: `At the end of the run.`,
  },
  {
    id: 'OPS-05', g: 'OPS', title: 'The old one-step fax purchase is retired', as: 'Operator, with Admin A\'s token', min: 2, flags: ['op'],
    steps: [
      [`Not read-only (sends one request that should be refused): {{POST /api/fax/buy-did-numbers}} with any body.`, `409 [[Fax lines are added with a fax licence. Buy a licence, then add the line.]] Nothing is authorised or charged.`],
    ],
    expect: `The old purchase answers 409 and takes no money.`,
    why: `That purchase is the one that charged a card and delivered nothing.`,
  },
  {
    id: 'OPS-06', g: 'OPS', title: 'An ordinary user cannot add or move a line by hand', as: 'Operator, with User B\'s token', min: 3, flags: ['op'],
    steps: [
      [`Not read-only (requests that should be refused): {{POST /api/fax/assign-line}} and {{POST /api/fax/reassign-line}}.`, `403 for both. No number is ordered and no line changes hands.`],
    ],
    expect: `The server enforces the permissions the screens hide the buttons for.`,
    why: `Hiding a button is not a permission.`,
  },
  {
    id: 'OPS-07', g: 'OPS', title: 'United States local numbers only, and only for people on the account', as: 'Operator, with Admin A\'s token', min: 4, flags: ['op'],
    steps: [
      [`Not read-only (should be refused): {{POST /api/fax/assign-line}} with a toll-free number, and again with a number that is not +1.`, `422 [[Fax numbers are sold as United States local numbers only.]] twice.`],
      [`Not read-only (should be refused): {{POST /api/fax/assign-line}} with {{assign_to_user_uuid}} of a person in another company.`, `422 [[That person is not on this account.]]`],
    ],
    expect: `The server refuses what the dialog never offers.`,
    why: `A request sent by hand must not buy what the screen does not sell.`,
    caution: `If one of these is NOT refused, a number has been ordered on a spare licence: release it and record Fail.`,
  },
  {
    id: 'OPS-08', g: 'OPS', title: 'Nobody can send from a line that is not theirs', as: 'Operator', min: 5, flags: ['op'],
    steps: [
      [`Not read-only (should be refused). With Admin A's token: {{POST /api/fax/send}} with {{from}} set to L2, which is User B's.`, `403 [[That fax number is not assigned to you.]] Nothing charged.`],
      [`With Admin A's token: {{POST /api/fax/send}} with {{from}} set to another company's fax line.`, `403 [[That fax number is not on this account.]]`],
      [`With User B's token, from L2: {{POST /api/fax/send}} with {{mediaUrl}} pointing at another company's fax folder.`, `422 [[The fax document does not belong to this account.]] Anything taken is returned.`],
    ],
    expect: `A line sends only for its owner, and only that company's documents.`,
    why: `Otherwise one customer could fax, and be billed, as another, or send another's document.`,
  },
  {
    id: 'OPS-09', g: 'OPS', title: 'The same fax sent twice by hand goes once', as: 'Operator, with User B\'s token', min: 4, flags: ['op', 'fax'],
    steps: [
      [`Not read-only (sends one real fax): {{POST /api/fax/send}} twice with the same body and the same {{idempotency_key}}.`, `One fax. The second answer has {{fax_details.duplicate: true}} and {{fax_cost: 0}}; one charge, and the included pages moved once.`],
    ],
    expect: `The key makes a repeated request harmless.`,
    why: `This is the rule behind every double-press case above.`,
  },
  {
    id: 'OPS-10', g: 'OPS', title: 'A fax line cannot be assigned as a call number', as: 'Operator, with Admin A\'s token', min: 2, flags: ['op'],
    steps: [
      [`Not read-only (should be refused): {{POST /api/did/assign-did/<uuid of L2>}}, the voice-number assign.`, `422 [[A fax line is assigned from its own action, not as a call number.]] L2 is unchanged.`],
    ],
    expect: `The call-number assign refuses a fax line.`,
    why: `That assign writes call handling and a caller ID, both wrong on a fax line.`,
  },
  {
    id: 'OPS-11', g: 'OPS', title: 'An internal fault does not sign anyone out', as: 'Operator (shell)', min: 4, opt: true, flags: ['op', 'set'],
    steps: [
      `NOT read-only: {{pm2 stop sms-api}}. Texts and fax stop for everybody until it is started again.`,
      [`In the portal open **Inbox**.`, `An error on the page; the person stays signed in.`],
      [`At once: {{pm2 start sms-api}}`, `The Inbox loads again after a reload.`],
    ],
    expect: `A broken service shows an error and leaves the session alone.`,
    why: `This fault used to sign every user out.`,
    caution: `This stops SMS and fax for every company for as long as the service is down. Do it at a quiet time, and start the service again immediately.`,
  },
  {
    id: 'OPS-12', g: 'OPS', title: 'The nightly release of call numbers is still off', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Read-only: {{grep -c '^VOICE_NUMBER_RELEASE_MODE=release' /var/www/prod/default-api/.env}}`, `{{0}}, until the owner has done the pre-checks in the runbook.`],
      [`Read-only, the morning after 02:30 UTC: {{grep -h VOICE_NUMBER_RELEASE_REPORT ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log | tail -3}}`, `Lines saying what the job WOULD have told the carrier to let go, and that the row is kept; none beginning {{VOICE_NUMBER_RELEASED}}. Do not copy the numbers into the note.`, 'o'],
    ],
    expect: `Until it is switched on, the nightly job reports and keeps the rows, and tells the voice carrier nothing.`,
    why: `The termination has never been tried against the real carrier, the carrier account is shared with another deployment, and a termination cannot be taken back once the number's period ends.`,
    needs: `Not a failure if the owner has already done the pre-checks and switched it on: write that in the note. Once the number-ageing patch is in (SET-04), a call number that came from the provider's own stock is never handed back by this job, whatever the switch says: see OPS-16.`,
  },
  {
    id: 'OPS-13', g: 'OPS', title: 'The carrier\'s key is not in the logs, and the logs are rotated', as: 'Operator (shell)', min: 3, flags: ['op'],
    steps: [
      [`Read-only. Count the readable keys in today's SMS request log, send any fax, and count again: {{grep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log}}`, `The count does not rise: since round 3 the key travels in a header the log does not write. (Today's file may still hold the copies written on 2 October, until the second scrub after 00:00 UTC.) Never paste a line.`],
      [`Read-only: {{grep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-*.log}} and, for the compressed ones, {{zgrep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-*.gz}}`, `0 for every file, after both scrubs.`],
      [`Read-only: {{ls -l /etc/logrotate.d/mcm-pm2-logs /etc/cron.daily/mcm-service-logs}} and {{stat -c '%a' /var/www/prod/default-api/logs /var/www/prod/sms-api/logs}}`, `Both files are there, and {{700}} twice.`],
    ],
    expect: `No key is written to the log any more, the old copies are masked, and the logs are rotated and closed to other users.`,
    why: `The first real faxes put the carrier's key in clear in a file that is kept, and nothing rotated the logs, which had grown to gigabytes.`,
    needs: `After the scrub runbook step. Rotating the key at the carrier afterwards is recommended: it is not a case, because only the owner can do it.`,
  },
  {
    id: 'OPS-14', g: 'OPS', title: 'Nobody without the permission can spend or release by hand', as: 'Operator, with the token of a person whose role has neither Change Plan nor Release', min: 3, flags: ['op'],
    steps: [
      [`Not read-only (should be refused). {{POST /api/company-addon/buy}} with the body {{{}}}, and {{POST /api/company-addon/cancel}} with an id that does not exist.`, `403 for both, with the server's sentence, before anything is checked. No payment, and nothing stopped.`, 'o'],
      [`Not read-only (should be refused). {{DELETE /api/did/delete-did/<a number that is not on the account>}} and {{POST /api/did/undo-release/<any id>}}.`, `403 for both. Without the check they would say the number is not found, and change nothing either.`, 'o'],
    ],
    expect: `The server enforces the permissions the screens hide the buttons for.`,
    why: `Until round 3 the add-on routes asked only for a sign-in, and the release routes asked for a permission no role has, so any member could spend the company's money or give its numbers away.`,
    caution: `Use only ids and numbers that do not exist, so that a request that is NOT refused still changes nothing, and tell the developer at once if one is not.`,
    needs: `Admin C's token, or User B's if you know its role has neither permission.`,
  },
  {
    id: 'OPS-15', g: 'OPS', title: 'The history cannot be read wider than it should', as: 'Operator, with User B\'s token, then Admin A\'s', min: 3, flags: ['op'],
    steps: [
      [`Not read-only, but it only asks. User B: {{POST /api/fax/ledger}} with the body {{{}}}, then with {{line}} set to the number of the test fax line (ending 9495).`, `The first: only L2's faxes. The second: no rows and a total of 0, as for a line with no faxes: another person's line is not shown to User B, and is not said to exist.`],
      [`Admin A: {{POST /api/fax/ledger}} with {{limit}} 201, and again with {{from}} after {{to}}.`, `422 [[Limit must be a whole number from 1 to 200.]] and 422 [[From must not be after To.]]`],
      [`Read a row of any answer.`, `No file name, no document address and no preview in any row.`],
    ],
    expect: `A person is shown their own lines' faxes, bad requests are refused in words, and no row carries a document.`,
    why: `A fax history names who sent what to whom; it is metadata for the company and nothing more.`,
  },
  {
    id: 'OPS-16', g: 'OPS', title: 'Number ageing reports, and puts nothing back on sale', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Read-only: {{grep -c '^NUMBER_RELIST_MODE=relist' /var/www/prod/default-api/.env}}`, `{{0}}: the patch arrives in report mode, and stays in it until the owner switches it on.`],
      [`Read-only, the morning after 02:30 UTC: {{grep -h NUMBER_RELIST_SUMMARY ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log | tail -1}}`, `One line for the night's run, with {{mode=report}} and {{relisted=0}}, ending that nothing was put back on sale and no stock row was changed. Lines beginning {{NUMBER_RELIST_REPORT}} say what it would have put back. The lines carry the last four digits of a number only; do not copy them into the note.`, 'o'],
      [`Back office → **Number Stock**: find a call number that a company released, if there is one.`, `[[Released — not for sale]]: it is not on the shelf.`, 'o'],
    ],
    expect: `With the patch in and not switched on, a released number from the provider's own stock is kept and only reported: nothing goes back on sale, and nothing is given back to the carrier.`,
    why: `A number may not be given to a different customer until it has aged, and the carrier account is shared with another deployment; the first nights are for reading what the job would do.`,
    needs: `Not live yet: needs the number-ageing patch (SET-04 says whether it is in). Without it there is no such line in the log: leave as Not run.`,
  },
  {
    id: 'OPS-17', g: 'OPS', title: 'A plan change by hand is refused, in words', as: 'Operator, with Admin C\'s token, then Admin A\'s', min: 4, flags: ['op'],
    steps: [
      [`Not read-only (should be refused). Admin C: {{POST /api/plan/change/request}} with the body {{{}}}, and {{GET /api/plan/cancel/request/<any id>}}.`, `403 for both, with the server's sentence, before anything is validated. Write the sentence down.`, 'o'],
      [`Not read-only (should be refused). Admin A: {{POST /api/plan/change/request}} with the body {{{"type":"IMMEDIATE"}}}, then {{{"action_type":"SIDEWAYS"}}}, then {{{"action_type":"UPGRADE"}}}.`, `422 each: [[A plan is changed by paying for it.]], then [[Say whether this is an upgrade, a downgrade or a cancellation.]], then [[That plan cannot be chosen.]]`],
      [`Admin A: the same request with {{{"action_type":"UPGRADE","requested_plan_uuid":"no-such-plan","duration":1}}}, then with {{{"action_type":"UPGRADE","requested_plan_uuid":"x"}}}.`, `422 each: [[That plan cannot be chosen.]], then [[That plan has no price for the billing cycle chosen.]]`],
      [`Admin A: reload **Billing → Plan** in the portal.`, `No request is waiting and the plan has not moved. Nothing was charged.`],
    ],
    expect: `Without the permission both requests are refused; with it, a request that is not a real plan change is refused in a sentence that says why, and nothing is stored.`,
    why: `A plan is changed by paying for it. A hand-made request used to be able to schedule a move to a plan that is not for sale, or on a cycle it has no price for.`,
    caution: `A sixth sentence, [[That billing cycle cannot be chosen.]], is for a plan that prices a cycle the renewal cannot run. It cannot be provoked without storing a request, so do not try.`,
    needs: `Needs Admin C's token for the first step; leave that step out, and say so, if there is no Admin C.`,
  },
  {
    id: 'OPS-18', g: 'OPS', title: 'Signing out ends only the caller\'s own sessions', as: 'Operator, with Admin A\'s token', min: 2, flags: ['op'],
    steps: [
      [`Not read-only (should be refused): {{POST /api/logout}} with a body that names User B: {{{"type":"all","user_uuid":"<User B's id>"}}}.`, `403 [[You can only sign out your own sessions.]]`],
      [`User B: open another page.`, `Still signed in.`],
    ],
    expect: `Nobody signs somebody else out through the sign-out route. Signing a person out is People → Sign out everywhere.`,
    why: `The route used to end the sessions of whoever the body named.`,
    caution: `Do this only if User B can be signed in again: if the request is NOT refused, User B's sessions were ended. Record Fail and tell the developer.`,
  },
  {
    id: 'OPS-19', g: 'OPS', title: 'A retired route answers in words', as: 'Operator, with any signed-in person\'s token', min: 1, flags: ['op'],
    steps: [
      [`Read-only: {{GET /api/did/list}}`, `410 [[This route has been retired.]] Nothing is returned.`],
    ],
    expect: `An old address that listed every number answers that it is retired, and gives nothing away.`,
    why: `Eight routes that nothing in the portal uses any more were still answering; this is one of them.`,
  },

  /* ---------------------------------------- Signature check: confirm enforce */
  {
    id: 'SIG-01', g: 'SIG', title: 'The setting is enforce', as: 'Operator (shell)', min: 1, flags: ['op'],
    steps: [
      [`Read-only: {{grep '^TELNYX_WEBHOOK_MODE=' /var/www/prod/default-api/.env}}`, `{{TELNYX_WEBHOOK_MODE=enforce}}`],
    ],
    expect: `The check is set to refuse what does not verify.`,
    why: `Observe lets everything through; only enforce stops a forged event from refunding or charging a fax.`,
  },
  {
    id: 'SIG-02', g: 'SIG', title: 'An unsigned event is refused', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      `Not read-only (sends one empty, unsigned event): {{curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'}}`,
      [`Look at the answer.`, `{{401}} with [[Invalid webhook signature.]]`],
      [`Read-only: {{grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log | tail}}`, `A line containing {{unverified (missing_signature)}} and {{mode=enforce}}.`],
    ],
    expect: `An unsigned event is refused, and logged as unverified.`,
    why: `This is what enforcing means; it has to be seen to refuse, not only to be set.`,
  },
  {
    id: 'SIG-03', g: 'SIG', title: 'A genuine carrier event verifies while it enforces', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Read-only. After a fax has been received (RCV-01) run: {{grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log | tail}}`, `Lines containing {{verified mode=enforce}}.`],
    ],
    expect: `Real events from the carrier are logged as verified in enforce mode.`,
    why: `Enforce refuses everything that does not verify, so real events must be seen to verify under it.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'SIG-04', g: 'SIG', title: 'Enforce does not block the carrier', as: 'User B, with somebody at the outside fax', min: 6, flags: ['fax'],
    steps: [
      [`Receive a fax again, as in RCV-01.`, `It arrives, is announced and opens.`],
      [`Send a fax to the outside number, as in SND-04, and leave the conversation open until it is final.`, `It reads [[Delivered]].`],
      [`Operator: run the grep from SIG-03.`, `New lines containing {{verified mode=enforce}}.`],
    ],
    expect: `Real faxes still flow both ways with enforce on.`,
    why: `If genuine events were refused, every fax would stay pending and no failed fax would be refunded.`,
    needs: `SIG-01 passed.`,
  },
  {
    id: 'SIG-05', g: 'SIG', title: 'The old addresses are closed', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Not read-only (should be refused). Send any body to the old fax address: {{POST …/api/v1/webhook/fax}}`, `{{401}}. Write the answer in the note.`, 'o'],
    ],
    expect: `No older address accepts an unsigned carrier event.`,
    why: `A check on the new address is worth little if the old one still listens.`,
    needs: `SIG-01 passed.`,
  },
];
