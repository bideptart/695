/* The test cases, as data. Markup inside strings:
 *   **text**   a button, tab or menu entry
 *   [[text]]   what the screen says, word for word
 *   {{text}}   a command or a literal to type
 * A step is a string (the action), or [action, what you should see], or
 * [action, what you should see, 'o'] when the wording could not be confirmed
 * from the code and the tester is asked to observe and note it.
 * Flags: pay (real payment), fax (needs an outside fax), op (operator),
 * set (changes a setting for everyone). smoke: in the short run. opt: optional.
 */

export const groups = [
  {
    key: 'SET',
    title: 'Setup',
    intro: `Two sign-ins that stay open for the whole run: Admin A in one browser, User B in another (or in a private window).`,
  },
  {
    key: 'PS',
    title: 'Provider settings',
    intro: `Every fax figure the portal shows is a setting on one row of the back office: **Add-ons**, the row whose Key is {{fax}}. Each case changes one setting, looks at the portal, and puts the setting back. Keep the back office open in one tab and the portal, signed in as Admin A, in another. After a change, reload the portal page: it shows at once or within a minute.`,
    warn: `These settings are shared. A price, an on-sale switch or the Active switch applies to every company on this site, and a plan's line applies to every company on that plan. Finish each case to its last step so nothing is left changed. Never use **Delete** on the fax row.`,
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
    key: 'SND',
    title: 'Sending',
    intro: `User B sends from L2. Follow the page counts exactly: the Money group assumes L2 has used 3 pages when this group ends.`,
  },
  {
    key: 'MON',
    title: 'Money and the meter',
    intro: `A fax inside the line's included pages costs nothing. Pages beyond them are charged a page at a time from the company's balance, at the plan's fax rate ($0.007 a page today). To see that without sending a thousand pages, MON-02 lowers the included pages for a few minutes and MON-10 puts them back. Wait until every fax from the Sending group reads Delivered or Failed before you start.`,
    warn: `MON-02 lowers the allowance for EVERY company on this site, not only the test company. While it is lowered, anybody's sixth page this month is charged and nobody can send a fax longer than 3 pages. Start this group only when you can run it straight through to MON-10, and do not stop for the day before MON-10 is a Pass.`,
  },
  {
    key: 'RCV',
    title: 'Receiving',
    intro: `There is no push for fax in this release. The list of conversations is asked for again every 30 seconds while the Fax tab is showing, and whenever you come back to the window. Somebody outside the company has to send the faxes in.`,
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
    title: 'Sign-out and notices',
    intro: `Signing out, and the strip on Numbers that speaks about a purchase made the old way. Nothing in this release makes such a strip any more; it is kept for the notes the old purchase left in people's browsers.`,
  },
  {
    key: 'REG',
    title: 'Nothing else broke',
    intro: `The parts of the product the fax work sat next to.`,
  },
  {
    key: 'OPS',
    title: 'Operator checks',
    intro: `For somebody with a shell on the server and the carrier and Stripe dashboards. Each case says whether it only reads. The hand-made requests are sent with a signed-in person's token; none of them should create a payment in Stripe.`,
  },
  {
    key: 'SIG',
    title: 'Switching the signature check to enforce',
    intro: `The check on the carrier's signature is in observe mode until one real event has been seen to verify. Until it is switched to enforce, a forged carrier event could refund or charge a fax. Run this group last, after a fax has been received in the Receiving group.`,
    warn: `SIG-03 changes how the server treats every carrier event for every company. Do it only after SIG-01 is a Pass. If genuine events are refused afterwards, set the mode back to observe and restart.`,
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
      [`In a new tab open https://695.mycountrymobile.com/version.json`, `A few lines of text that name the build (a commit id). Copy the id into "Build tested" in the notebook above.`, 'o'],
    ],
    expect: `Every page opens, you stay signed in, and the build id is in the notebook.`,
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

  /* ------------------------------------------------ Provider settings */
  {
    id: 'PS-01', g: 'PS', title: 'The fax settings, written down', as: 'Back office, then Admin A', min: 4,
    steps: [
      [`Back office (https://admin-695.mycountrymobile.com): open **Add-ons** and find the row whose Key is {{fax}}.`, `Price [[$10.00 + $0.79 set-up]]; Per [[number]]; Purchasable [[Yes]]; Included on [[Every plan, as an add-on]]; Status [[Active]].`],
      [`Open the row's menu and choose **Edit**.`, `A panel headed [[Edit add-on]].`],
      `Copy into the notebook above: Price, Set-up fee (one-off), Maximum quantity (0 = no limit), Purchasable here, and anything listed under "Included on these plans".`,
      [`Copy the whole text of **Grants (optional JSON)** into the notebook, character for character.`, `It should hold two figures: fax_included_pages (1000) and fax_max_pages_per_fax (100). How the field writes them is not fixed. If it shows anything other than a short line in curly brackets with those two figures, say so in the note and tell the developer before MON-02.`, 'o'],
      `Press **Cancel**.`,
      [`Portal, as Admin A: **Admin settings → Billing → Add-ons**. Find the fax card (named "Internet fax" unless it has been renamed) under [[Per number]].`, `[[$10.00]] followed by [[per number a month]]; [[One-off fee]] with [[$0.79]]; [[Pages included]]: [[1,000 a line, each month]]; [[Most pages in one fax]]: [[100]]; [[Most licences an account may hold]]: [[10]]. No "$0.00", no "$NaN", no "Price not set".`],
    ],
    expect: `The portal shows exactly what the back office holds, and every setting is in the notebook.`,
    why: `Every later case that changes a setting is put back from what you write down here.`,
  },
  {
    id: 'PS-02', g: 'PS', title: 'A new price reaches the portal', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row, change **Price** to 11 and press **Update**.`, `The row shows [[$11.00 + $0.79 set-up]].`],
      [`Admin A: reload the Add-ons page.`, `The fax card shows [[$11.00]].`],
      [`Admin A: **Admin settings → People**, open any person's **More** menu and choose **Add a fax line**.`, `A dialog headed [[Add a fax line]]. [[Fax licence, a month]] shows [[$11.00]].`],
      `Press **Cancel**.`,
      [`Back office: put **Price** back to the figure in the notebook and press **Update**.`, `The row shows the old price.`],
      [`Admin A: reload the Add-ons page.`, `The fax card shows the old price.`],
    ],
    expect: `The price on the card and in the dialog follows the back office both ways, and ends where it started.`,
    why: `A customer must be quoted today's price, and the price is the provider's to change without a new release.`,
  },
  {
    id: 'PS-03', g: 'PS', title: 'Off sale stops new lines, not the lines that exist', as: 'Back office, then Admin A', min: 5, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row, set **Purchasable here** to [[No - shown, not sold here]], type a sentence of your own in **Reason shown to the admin** (for example: Fax is paused for a test.) and press **Update**.`, `Purchasable reads [[No - ]] followed by your sentence.`],
      [`Admin A: reload the Add-ons page.`, `The fax card is still there with its price and its [[Pages included]] line. Where the buttons were it says your sentence. No **Buy licences**. The [[Fax lines]] row says your sentence and has no **Add a fax line**.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `The dialog shows your sentence in a yellow box. No [[Choose a number]], no price, and only **Close**.`],
      `Press **Close**.`,
      [`If Admin A owns the existing line +16146359495: open **Inbox → Fax**. (If not, skip this step and say so in the note.)`, `The line is still in [[Fax number]] and its conversations still open.`],
      [`Back office: set **Purchasable here** back to [[Yes - can be bought]] and press **Update**.`, `Purchasable reads [[Yes]].`],
      [`Admin A: reload the Add-ons page.`, `**Buy licences** and **Add a fax line** are back.`],
    ],
    expect: `Off sale removes every way to buy a licence or add a line and shows the provider's own sentence, while the existing line keeps working.`,
    why: `The provider must be able to pause sales without cutting off customers who already pay.`,
  },
  {
    id: 'PS-04', g: 'PS', title: 'Not sold on one plan', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      `Back office: **Edit** the fax row. Under [[Included on these plans]] choose the test company's plan in [[Add a plan...]].`,
      [`Set that plan's line to [[Not available on this plan]] and press **Update**.`, `Included on reads [[1 plan blocked]].`],
      [`Admin A: reload the Add-ons page.`, `Where the buttons were the card says [[Not available on your plan.]] The [[Fax lines]] row says [[Fax licences are not available on your plan.]] No **Buy licences**, no **Add a fax line**.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `[[Fax licences are not available on your plan.]] Nothing to choose; only **Close**.`],
      `Press **Close**. Leave the plan's line in place: the next two cases change it and PS-06 removes it.`,
    ],
    expect: `A company on a blocked plan is told so and is offered nothing to buy.`,
    why: `Which plans may have fax is the provider's decision, and it has to hold in every place a line can be added.`,
    needs: `Run PS-04, PS-05 and PS-06 together: the plan's line is removed at the end of PS-06.`,
  },
  {
    id: 'PS-05', g: 'PS', title: 'A plan with a price of its own', as: 'Back office, then Admin A', min: 3, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row, change that plan's line to [[Add-on (extra, at this price)]], type 7 in [[Base price]] and press **Update**.`, `Saved.`],
      [`Admin A: reload the Add-ons page.`, `The fax card shows [[$7.00]], not the price in the notebook.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `[[Fax licence, a month]] shows [[$7.00]].`],
      `Press **Cancel**.`,
    ],
    expect: `The plan's own price replaces the catalogue price everywhere the price is shown.`,
    why: `What the card shows is what the purchase charges; two prices for one thing end in a refund.`,
    needs: `Follows PS-04.`,
  },
  {
    id: 'PS-06', g: 'PS', title: 'Free on a plan, then back to normal', as: 'Back office, then Admin A', min: 5, flags: ['set'],
    steps: [
      [`Back office: **Edit** the fax row, change that plan's line to [[Included (free on this plan)]] and press **Update**.`, `Included on reads [[1 plan free]].`],
      [`Admin A: reload the Add-ons page.`, `In place of a price the fax card says [[Included with your plan]]. [[How it is charged]] says [[Included with your plan.]] There is no [[One-off fee]] line. Beside the buttons: [[Included with your plan, so adding it costs nothing.]]`],
      [`Press **Buy licences**.`, `A dialog saying [[Included with your plan. Nothing is charged today, and nothing is added to your bill.]] A button **Add it to your plan** and no card form.`],
      `Close the dialog with the cross. Do not press **Add it to your plan**: it would add a licence.`,
      [`**People** → a **More** menu → **Add a fax line**.`, `[[Fax licence, a month]] reads [[No charge on your plan]]; [[One-off fee]] reads [[None]].`],
      `Press **Cancel**.`,
      [`Back office: **Edit** the fax row, press **Remove** on that plan's line and press **Update**.`, `Included on reads [[Every plan, as an add-on]] again.`],
      [`Admin A: reload the Add-ons page.`, `The price and the one-off fee are back to the notebook's figures.`],
    ],
    expect: `A plan that includes fax says so in words, asks for no card, and the override is gone at the end.`,
    why: `"$0.00" printed as a price is an offer somebody will hold us to; free must be said as free, and only where it is.`,
    needs: `Follows PS-05. If you stop before the last two steps the test company's plan stays free.`,
  },
  {
    id: 'PS-07', g: 'PS', title: 'Deactivate hides fax, Activate brings it back', as: 'Back office, then Admin A', min: 4, flags: ['set'],
    steps: [
      [`Back office: the fax row's menu → **Deactivate**.`, `Status reads [[Inactive]].`],
      [`Admin A: reload the Add-ons page.`, `There is no fax card at all.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `A sentence saying fax licences are not on sale (the built-in one is [[Fax licences are not on sale.]]; you see your own sentence from PS-03 instead if the back office kept it). Nothing to choose; only **Close**.`, 'o'],
      `Press **Close**.`,
      [`Back office: the fax row's menu → **Activate**.`, `Status reads [[Active]].`],
      [`Admin A: reload the Add-ons page.`, `The fax card is back and every figure is what it was in PS-01.`],
    ],
    expect: `An inactive row removes fax from sale completely, and activating it restores every figure.`,
    why: `The Active switch is the provider's off switch for the whole product.`,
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
      [`Press **Buy licences** on the fax card.`, `A dialog headed [[Add Internet fax]]. [[How many?]] starts at 1. Under it: [[Up to 9. Charged per number.]]`],
      [`Read the price table.`, `[[1 × Internet fax, rest of this period]] with the days left and the monthly price under it; [[Registration, 1 number]] with [[One-off, charged in full]], which is the one-off fee; a Tax line; [[Total today]]; [[Then, each month]] with [[Added to the plan bill from the next period, before tax]].`],
      [`Check the first line by hand: the monthly price ÷ the days in the period × the days left, to the cent.`, `Example: $10.00 with 18 of 30 days left is $6.00. (A part-period that comes to under 51 cents is charged as $0.51.)`],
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
      [`Open **Billing → Licences & resources**, tab **Licences**.`, `Under the plan seats, one line for each fax licence purchase with its quantity and the price it was bought at (the existing line's reads like [[1 × $0 a number a month]], the new one [[1 × $10 a number a month]]), and a line [[Add-ons, a month]].`],
      [`Open the tab **Fax**.`, `A card [[Fax lines]] with [[Period]] and this month's name. [[Fax licences]]: [[2 held · 1 in use · 1 spare]]. [[Pages included]]: [[1,000 a line, each month]]. One line for +16146359495 with its owner's name and [[… of 1,000 included pages used]]. At the foot: [[Received faxes cost nothing and are not counted.]]`],
    ],
    expect: `Billing shows each purchase at the price it was bought at, and the same three counts as the Add-ons card.`,
    why: `The bill and the catalogue have to tell one story about what is held.`,
    needs: `LIC-04 passed.`,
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
      [`**Numbers → All numbers** → **Add fax line**.`, `The same dialog, saying [[It belongs to one person, and their faxes arrive in their Inbox.]] A box: [[All your fax licences are in use. Adding this line buys another.]] with [[Fax licence, a month]] (the price), [[One-off fee]] (the fee) and [[Due today, before tax]] with the days left in the period (example: $6.00 + $0.79 = $6.79). A list [[Who is the line for?]]`],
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
      [`Back office: **Add-ons** → fax → **Edit** → set **Maximum quantity (0 = no limit)** to 3 and press **Update**. (If the account holds a number other than 3, use that number.)`, `Saved.`],
      [`Admin A: reload the Add-ons page.`, `[[Most licences an account may hold]]: [[3]]. Beside [[On your plan: 3]]: [[This account already holds as many fax licences as it may.]] No **Buy licences**. [[Fax lines]]: [[Every fax licence is in use, and this account already holds the most it may: 3. Release a fax line to free a licence.]] No **Add a fax line**.`],
      [`**People** → a **More** menu → **Add a fax line**.`, `The same sentence in a yellow box. Nothing to choose and nothing to pay; only **Close**.`],
      `Press **Close**.`,
      [`Back office: put **Maximum quantity** back to the figure in the notebook and press **Update**.`, `Saved.`],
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
      [`L3 → **Release Number**.`, `A dialog [[Release fax number]]: [[Release L3? Admin A loses this fax line at once and can no longer send or receive faxes on it. The number is kept for 30 days, during which you can bring it back from the Released tab; it comes back unassigned. After that it is given back to the carrier and cannot be recovered. Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page.]]`],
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
      [`**Numbers → Released**.`, `A panel [[Leaving the account soon]]: [[Released numbers are kept for 30 days before they go back to the carrier.]] L3 is listed with a [[Goes back on]] date about 30 days away and a **Bring back** button.`],
      [`Press **Bring back** on L3.`, `A green message saying the number is back on the account. L3 leaves the panel. Write the message's words in the note.`, 'o'],
      [`Open **Numbers → All numbers**.`, `L3 is back with its [[FAX]] badge, assigned to [[Nobody]], with [[Not assigned to anyone, so its faxes reach no Inbox]].`],
      [`Open **Billing → Add-ons** and read the fax card.`, `[[3 held · 3 in use · 0 spare]] again.`],
    ],
    expect: `Inside the 30 days a released line comes back, unassigned, and uses a licence again.`,
    why: `Release is the one fax action that is easy to press by mistake.`,
    needs: `NUM-05 passed.`,
  },
  {
    id: 'NUM-07', g: 'NUM', title: 'A fax line is never offered as a call number', as: 'Admin A', min: 4,
    steps: [
      [`**Admin settings → People** → any **More** menu → **Assign a number**.`, `Voice numbers are offered. The fax lines are not, although L3 is unassigned.`, 'o'],
      `Close it without choosing.`,
      [`**Directory → People** → a person's row menu → **Assign caller ID** (or **Change caller ID**).`, `No fax line is offered as a caller ID.`, 'o'],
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
      [`Open **Billing → Add-ons**.`, `With licences from more than one purchase the fax card has one **Stop** for each, named by what it is, for example [[Stop 1 at $10 a number a month]].`],
      [`Press the **Stop** for a licence you bought in this run (not the one at $0), then **Stop at the end of the period**.`, `A green message saying it ends with the current plan period. Under the card: [[Stopping: 1 ends]] and a date. The card still reads [[3 held · 2 in use · 1 spare]] until that date.`, 'o'],
      [`Open **Billing → Licences & resources → Licences**.`, `The line for that licence now says [[ends]] and the date.`],
      [`Back on Add-ons, press a **Stop** that is still there and confirm.`, `A red message [[Release a fax line first.]] Two licences carry on and two lines use them.`],
    ],
    expect: `A spare licence can be stopped, it is clear which purchase is ending, and a licence still in use cannot be stopped.`,
    why: `Stopping the wrong purchase, at the wrong price, is a billing dispute.`,
    caution: `Stopping cannot be taken back from this screen. From here on the company has +16146359495 and L2 in use, and L3 waiting out its 30 days.`,
    needs: `NUM-07 done.`,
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
      [`**New** → **Send New Fax**.`, `A panel [[New fax]]. [[From:]] is L2. [[To:]] is empty. [[Upload a PDF]]. Above the buttons: [[1,000 of 1,000 included pages left this month on this line.]] and [[A fax is one PDF. Attach it above, then send.]]`],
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
      [`With the 3-page PDF attached, type +16146359495 in [[To:]] and press **Send Fax**.`, `Refused: [[You can not send fax to your own company DID number.]] The panel stays open. Nothing appears in the list of conversations.`],
    ],
    expect: `The fax is refused and nothing is sent or counted.`,
    why: `Faxing between two numbers of one company is not supported; it must fail cleanly, not half-send.`,
  },
  {
    id: 'SND-04', g: 'SND', title: 'Send a three-page fax to an outside number', as: 'User B', min: 4, smoke: true, flags: ['fax'],
    steps: [
      `If the panel is not open: **New** → **Send New Fax**, and attach the 3-page PDF.`,
      [`Type the outside fax number in [[To:]] and press **Send Fax**.`, `[[Fax sent. 3 pages came from the allowance — nothing was charged. 997 pages left on this line this month.]] The panel closes. A conversation with the outside number appears, tagged [[Sent]].`],
      [`Open the conversation.`, `The file's name, [[3 pages]], and a status in amber that is not final yet (such as Queued or Sending). Before the fax is final a figure may or may not be shown beside the status: write down what you see.`, 'o'],
      [`Press the refresh button in the header every minute or so.`, `The status becomes [[Delivered]] (green). Beside it: [[Not charged]].`],
      [`At the outside fax machine, look at what arrived.`, `All 3 pages, legible.`],
      [`Press the open control on the fax (**Open PDF**).`, `The PDF that was sent, in a new tab.`],
    ],
    expect: `The fax arrives complete, reads Delivered and Not charged, and the line has 997 pages left.`,
    why: `This is the product: a page that leaves here must arrive there, and be counted once.`,
    needs: `ADD-02 passed (L2 is User B's).`,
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
      [`**New** → **Send New Fax**: attach the 1-page PDF, put the number that is not a fax machine in [[To:]], press **Send Fax**.`, `[[Fax sent. 1 page came from the allowance — nothing was charged. 996 pages left on this line this month.]]`],
      [`Open that conversation and refresh until the status is final. It can take several minutes.`, `[[Failed]] (red), a line beginning [[Reason:]], [[Not charged]], and under it **Send again**. Write the reason in the note.`, 'o'],
      [`**New** → **Send New Fax**, and read the line above the buttons.`, `[[997 of 1,000 included pages left this month on this line.]] The failed fax gave its page back.`],
      `Close the panel.`,
    ],
    expect: `A failed fax says why, costs nothing, and its page returns to the allowance.`,
    why: `Nobody should pay, in money or in pages, for a fax that did not arrive.`,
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

  /* ------------------------------------------------ Money and the meter */
  {
    id: 'MON-01', g: 'MON', title: 'Billing shows the pages a line has used', as: 'Admin A', min: 1, smoke: true,
    steps: [
      [`**Billing → Licences & resources → Fax**, the line for L2.`, `[[3 of 1,000 included pages used]], a short bar, [[1 fax · 3 pages sent]]. No warning.`],
    ],
    expect: `The meter counts the three delivered pages and not the page of the fax that failed.`,
    why: `This meter is what a customer checks a bill against.`,
    needs: `SND-04 passed. If SND-06 was run, wait until its fax reads Failed.`,
  },
  {
    id: 'MON-02', g: 'MON', title: 'Lower the allowance for the test', as: 'Back office, then Admin A and User B', min: 4, flags: ['set'],
    steps: [
      `Back office: **Add-ons** → fax → **Edit**.`,
      `Replace the whole text of **Grants (optional JSON)** with {{{"fax_included_pages": 5, "fax_max_pages_per_fax": 3}}} (if MON-01 showed a number other than 3, use that number plus 2 in place of 5).`,
      [`Press **Update**.`, `The panel closes and the row is saved. If pressing **Update** seems to do nothing, the text is not valid JSON: retype it exactly. If it still will not save, stop and ask the operator to set the two figures instead.`, 'o'],
      [`Admin A: reload **Billing → Licences & resources → Fax**.`, `[[Pages included]]: [[5 a line, each month]]. [[Most pages in one fax]]: [[3]]. L2: [[3 of 5 included pages used]]. No warning yet.`],
      [`Admin A: open **Billing → Credit & payment** and write the [[Current balance]] in this case's note.`, `A figure in dollars and cents. A page costs under a cent, so this screen cannot show a single page being charged; the exact amounts are read on the Fax tab in the cases below.`, 'o'],
      [`User B: reload the portal, then **Inbox → Fax → New → Send New Fax**.`, `[[2 of 5 included pages left this month on this line.]]`],
    ],
    expect: `The portal and the composer follow the lowered figures within a reload.`,
    why: `The allowance is a provider setting; lowering it is the only way to see overage without sending a thousand pages.`,
    caution: `From this step until MON-10 the allowance is 5 pages and the longest fax is 3 pages for every company on the site. Go straight on.`,
    needs: `MON-01 passed, and PS-01's notebook holds the original Grants text.`,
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
      [`Admin A: reload the **Fax** tab on Billing.`, `L2: [[5 of 5 included pages used]]; [[All included pages are used. Further pages this month are charged per page.]]; [[2 pages beyond the allowance · $0.014]]; [[3 faxes · 7 pages sent]].`],
      [`Admin A: look at the balance and write it in the note.`, `It should be lower by 2 pages at the rate ($0.014). The screen shows cents, so you may see it fall by a cent or not at all. It must not have gone up, and must not have fallen by more than two cents.`, 'o'],
      [`User B: once that fax reads Delivered, open the conversation.`, `That fax reads [[3 pages]] and [[$0.014]].`],
    ],
    expect: `Only the two pages beyond the allowance are charged, and the same $0.014 is shown on Billing and on the fax.`,
    why: `A fax that straddles the allowance is where a charge is most easily doubled or dropped.`,
    needs: `MON-03 passed.`,
  },
  {
    id: 'MON-05', g: 'MON', title: 'Wholly beyond the allowance, and a double press', as: 'User B, then Admin A', min: 4, flags: ['fax', 'set'],
    steps: [
      [`User B: **New → Send New Fax** and attach the 3-page PDF.`, `[[No included pages left this month on this line (5 a month) — pages are charged per page.]] and [[All 3 pages of this fax are beyond the allowance, charged per page.]]`],
      `Remove the PDF with the cross on the file, without sending.`,
      [`Attach the 1-page PDF, put the outside fax number in [[To:]], and press **Send Fax** twice as fast as you can.`, `One message: [[Fax sent. 1 page was charged per page. No included pages are left on this line this month.]] One new fax in the conversation, not two.`],
      [`Admin A: reload the **Fax** tab on Billing.`, `L2: [[3 pages beyond the allowance · $0.021]]. One page more than before, not two.`],
      [`Admin A: look at the balance and write it in the note.`, `Lower by one page's rate ($0.007) at most: about a cent, or no visible change.`, 'o'],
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
      [`Admin A: reload the **Fax** tab on Billing.`, `L2 reads [[3 pages beyond the allowance · $0.021]] again: the failed page is not counted.`],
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
      `Close the panel.`,
    ],
    expect: `A document over the limit is refused before anything is uploaded, and the message gives the limit.`,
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
      [`Back office: **Add-ons** → fax → **Edit**. Replace the text of **Grants (optional JSON)** with exactly what the notebook holds (with today's settings: {{{"fax_included_pages": 1000, "fax_max_pages_per_fax": 100}}}) and press **Update**.`, `Saved.`, 'o'],
      [`Admin A: reload **Billing → Licences & resources → Fax**.`, `[[Pages included]]: [[1,000 a line, each month]]. [[Most pages in one fax]]: [[100]]. L2: [[5 of 1,000 included pages used]], no warning, and still [[3 pages beyond the allowance · $0.021]].`],
      [`Admin A: open **Billing → Add-ons** and read the fax card.`, `The same two figures: 1,000 pages and 100 pages in one fax.`],
    ],
    expect: `Both figures are back to the notebook's, on Billing and on the Add-ons card.`,
    why: `Until this passes every company on the site is being charged from its sixth page.`,
    caution: `Do not stop for the day before this case is a Pass. If the field will not save, the operator can set the figures from the server; say so in the note.`,
    needs: `Always run this if MON-02 was started, whatever happened in between.`,
  },

  /* -------------------------------------------------------- Receiving */
  {
    id: 'RCV-01', g: 'RCV', title: 'A new fax is noticed within 30 seconds', as: 'User B, with somebody at the outside fax', min: 3, smoke: true, flags: ['fax'],
    steps: [
      `User B: open **Inbox → Fax** and leave it on the list of conversations.`,
      `From the outside fax, send a 2-page fax to L2.`,
      [`Wait without reloading (or click away to another window and back).`, `Once the fax has arrived, within about 30 seconds: one notice beginning [[New fax from]] with the sender's number; [[1 new]] on that conversation's row; [[1]] on the **Fax** tab.`],
      [`Open the conversation.`, `The fax on the left-hand side, [[2 pages]], [[Received]] (green). No charge beside it; if any figure shows, write it in the note. The [[1 new]] and the number on the tab go.`, 'o'],
      [`Press the open control on the fax.`, `The document the outside party sent.`],
    ],
    expect: `The fax appears by itself, is announced once, is counted as unread until opened, and opens.`,
    why: `There is no push yet, so the 30-second check is the only way somebody learns a fax has come.`,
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
    ],
    expect: `The document opens long after the carrier's own link would have run out.`,
    why: `The copy is kept on this site, not at the carrier.`,
    needs: `RCV-01 passed. Come back to this at the end of the run.`,
  },
  {
    id: 'RCV-06', g: 'RCV', title: 'The carrier got an answer for every event', as: 'Operator', min: 2, flags: ['op'],
    steps: [
      [`In the carrier's portal open Debugging → webhooks. This only reads.`, `Each event for the faxes above was answered 200, with no retries.`],
    ],
    expect: `No event was refused or retried.`,
    why: `A retried event is how a fax is charged, refunded or announced twice.`,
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
    id: 'OUT-02', g: 'OUT', title: 'The notice for an old purchase that never finished', as: 'Admin A', min: 3, opt: true,
    steps: [
      `Signed in as Admin A, open the browser's console on the portal (F12, then Console).`,
      `Paste this one line, with NUMBER replaced by any United States number that is not on the account, and press Enter: {{localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 25 * 60000, isFax: true }]))}}`,
      [`Open **Numbers → All numbers**.`, `A yellow strip above the table with the number, a badge [[Fax · Not confirmed]] and: [[We could not confirm this order. It was placed 25 minutes ago and the number is still not in your inventory. Your card may have been charged. Do not buy this number again - contact support and quote]] the number [[, and they will find the order.]] It does not say the card was not charged, and it does not say "cancelled".`],
      [`Press the cross on the strip, then reload.`, `The strip goes and does not come back.`],
    ],
    expect: `A stalled purchase is described without claiming anything about the card that the browser cannot know.`,
    why: `On 1 October the old wording told a customer they had not been charged when they had.`,
    needs: `Needs the browser console. This plants a note in your own browser only; nothing is sent to the server.`,
  },
  {
    id: 'OUT-03', g: 'OUT', title: 'The "setting up" notice', as: 'Admin A', min: 3, opt: true,
    steps: [
      `In the console paste this line, with NUMBER replaced as before, and press Enter: {{localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: 'NUMBER', startedAt: Date.now() - 60000, isFax: true }]))}}`,
      [`Reload **Numbers → All numbers**.`, `A tinted strip with a badge [[Fax · Setting up]] and: [[Payment authorized. This number is being set up - it should appear in the list below on its own, usually within a minute.]] After ten minutes it turns into the strip from OUT-02.`],
      [`Press the cross on the strip, then reload.`, `The strip goes and does not come back.`],
      `If a strip is left behind, clear it from the console: {{localStorage.removeItem('mcm.pendingNumberPurchases.v1')}}`,
    ],
    expect: `A purchase still inside its ten minutes is described as being set up, and can be dismissed.`,
    why: `The strip stays for the notes the old purchase left in people's browsers.`,
    needs: `Needs the browser console.`,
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
    id: 'REG-02', g: 'REG', title: 'Buy a voice number', as: 'Admin A', min: 3, flags: ['pay'],
    steps: [
      `**Numbers → All numbers** → **Add number**, and choose one local number.`,
      [`Pay with the card.`, `The purchase completes as it did before this release, and the number appears in the table without a [[FAX]] badge.`, 'o'],
    ],
    expect: `A voice number can still be bought, and it is not a fax line.`,
    why: `The fax purchase was taken out of this path; the voice purchase must be untouched.`,
    caution: `This is the third real payment of the run, and it leaves a number on the account that is billed each month until it is released.`,
  },
  {
    id: 'REG-03', g: 'REG', title: 'Assign and unassign a voice number', as: 'Admin A', min: 3,
    steps: [
      [`Assign an unassigned voice number to a person, then take it off them again.`, `Both work as before.`, 'o'],
      [`If you have an admin of a different company: signed in as them, try to unassign a number of the test company.`, `Refused. (Skip this step, and say so, if you have no such login.)`, 'o'],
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
      [`Start a video meeting, alone or with as many people as you can gather.`, `It is laid out as before.`],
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
      [`At the end of the run, think back over the whole of it.`, `Neither Admin A nor User B was signed out at any time, apart from OUT-01.`],
    ],
    expect: `Two hours of ordinary use without being signed out.`,
    why: `Until 1 October opening the Inbox could sign a person out.`,
  },

  /* --------------------------------------------------- Operator checks */
  {
    id: 'OPS-01', g: 'OPS', title: 'Stripe shows exactly the payments that were made', as: 'Operator (Stripe dashboard)', min: 3, flags: ['op'],
    steps: [
      [`Read-only. In the Stripe dashboard find the payment made in LIC-04.`, `One payment, equal to that case's [[Total today]] to the cent.`],
      [`Look for a payment at the time of ADD-02.`, `None: a line added on a spare licence is not a payment.`],
      [`Find the payment made in ADD-04.`, `One payment, equal to that case's [[Total today]].`],
      [`If REG-02 was run, find its payment.`, `One payment for the voice number.`],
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

  /* --------------------------------------------- Signature check: enforce */
  {
    id: 'SIG-01', g: 'SIG', title: 'A genuine carrier event verifies', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Read-only. After a fax has been received (RCV-01) run: {{grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log | tail}}`, `Lines containing {{verified mode=observe}}.`],
    ],
    expect: `At least one real event from the carrier is logged as verified.`,
    why: `Enforce refuses everything that does not verify, so it must be seen to verify first.`,
    needs: `RCV-01 passed.`,
  },
  {
    id: 'SIG-02', g: 'SIG', title: 'A forged event is seen', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      `Not read-only (sends one empty, unsigned event): {{curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'}}`,
      [`Run the grep from SIG-01 again.`, `A line containing {{unverified (missing_signature)}} and {{mode=observe}}. In observe mode the event is still let through.`],
    ],
    expect: `An unsigned event is recognised and logged as unverified.`,
    why: `The check has to tell a forgery from the real thing before it is trusted to refuse one.`,
  },
  {
    id: 'SIG-03', g: 'SIG', title: 'Switch to enforce', as: 'Operator (shell)', min: 4, flags: ['op', 'set'],
    steps: [
      `NOT read-only, and only after SIG-01 is a Pass: set {{TELNYX_WEBHOOK_MODE=enforce}} in {{/var/www/prod/default-api/.env}} and restart default-api.`,
      [`Send the request from SIG-02 again.`, `{{401}} [[Invalid webhook signature.]]`],
    ],
    expect: `An unsigned event is now refused.`,
    why: `Until this is on, a forged carrier event could refund or charge a fax.`,
    caution: `This changes how every carrier event is treated, for every company. To go back, set the mode to observe and restart default-api.`,
    needs: `SIG-01 passed.`,
  },
  {
    id: 'SIG-04', g: 'SIG', title: 'Enforce does not block the carrier', as: 'User B, with somebody at the outside fax', min: 6, flags: ['fax'],
    steps: [
      [`Receive a fax again, as in RCV-01.`, `It arrives, is announced and opens.`],
      [`Send a fax to the outside number, as in SND-04, and refresh until it is final.`, `It reads [[Delivered]].`],
      [`Operator: run the grep from SIG-01.`, `New lines containing {{verified mode=enforce}}.`],
    ],
    expect: `Real faxes still flow both ways with enforce on.`,
    why: `If genuine events were refused, every fax would stay pending and no failed fax would be refunded.`,
    needs: `SIG-03 passed.`,
  },
  {
    id: 'SIG-05', g: 'SIG', title: 'The old addresses are closed', as: 'Operator (shell)', min: 2, flags: ['op'],
    steps: [
      [`Not read-only (should be refused). With enforce on, send any body to the old fax address: {{POST …/api/v1/webhook/fax}}`, `{{401}}. Write the answer in the note.`, 'o'],
    ],
    expect: `No older address accepts an unsigned carrier event.`,
    why: `A check on the new address is worth little if the old one still listens.`,
    needs: `SIG-03 passed.`,
  },
];
