/* Everything we sell, on one page.
 *
 * Billing already answers "what am I on" (Summary) and "change it" (Plan).
 * Neither answers "what else could I buy", which is the question somebody
 * arrives with when their team has outgrown the plan they signed up on. This
 * is that page: four products, every tier, every feature, and the add-ons.
 *
 * **It deliberately cannot take money.** Choosing a tier sends you to the
 * existing Change plan screen, which prices the change on the server and
 * charges through the payment flow that is already proven. A buy button here
 * would have to post a price the browser worked out, and the endpoint that
 * accepts one charges what it is sent — see the note on the Add-ons screen.
 * Quoted editions open a conversation instead, because that is genuinely how
 * they are priced.
 *
 * Features carry their readiness. A line marked "Coming" is being built now
 * and is not part of what this account can use today. Showing it plainly is
 * the point: a customer who budgets around a feature that has not landed finds
 * out at the worst possible moment.
 *
 * **The products, tiers and prices come from the plan records**, the same ones
 * /pricing and Change plan read, through `productsFromPlans`. They used to
 * come from the hand-written catalogue, which had drifted: it showed tiers
 * nobody could buy and an annual discount the records did not give. The
 * catalogue is still where the writing lives — what each tier is for, what is
 * in it, and which lines are not built yet.
 *
 * **It is not a price list to fall back on.** While the records are on their
 * way, when they cannot be read and when they hold nothing to show, this screen
 * used to print the catalogue's own tiers at the catalogue's own prices, as
 * "our standard published prices". Those are figures typed into the portal;
 * the back office cannot change them. The screen now says, in words, that it
 * has no price list (`priceListWords`), and shows no plan and no price.
 */

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';

import { AdminPage } from '@/pages/admin-settings/page-shell';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import { formatMoney } from '@/lib/billing-money';
import { useGetPlans } from '@/hooks/common';
import { ABSOLUTE } from '../billing-sections';
import { type Product, type ProductTier, type PlanFeature } from '@/lib/product-plans';
import {
  PRICE_LIST_NOT_SENT_TEXT,
  annualSavingPct,
  priceListWords,
  productsFromPlans,
} from '@/lib/product-plans-live';
import { readCatalogue } from '@/lib/addons';
import { ADD_ONS_NOT_SENT_TEXT, addOnOffer } from '@/lib/addon-offer';
import { getAddonCatalogueQuiet } from '@/services/api';

type Billing = 'monthly' | 'yearly';

/* A per-minute rate is often under a cent, and formatMoney rounds to cents -
   so $0.012 printed as "$0.01", a wrong number on a billing screen. Keep up
   to three decimals and drop only trailing zeros, so 0.25 still reads $0.25. */
const formatRate = (rate: number): string =>
  rate >= 1 ? (formatMoney(rate) ?? String(rate)) : `$${rate.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}`;

/* Where "Talk to us" goes. A mailto rather than a form: there is no enquiry
   endpoint on this platform, and a form that posts nowhere is worse than an
   email client that opens. */
const SALES_MAILTO = (tierName: string, productName: string) =>
  `mailto:sales@mycountrymobile.com?subject=${encodeURIComponent(
    `${productName} — ${tierName}`,
  )}&body=${encodeURIComponent(
    `Please quote us for ${productName} (${tierName}).\n\nHow many seats: \nRoughly how many calls a day: \nWhich countries we call: \n`,
  )}`;

const PriceLine = ({ tier, billing }: { tier: ProductTier; billing: Billing }) => {
  if (tier.monthlyPerSeat === null) {
    return (
      <div className="flex flex-col">
        <span className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Talk to us</span>
        <span className="text-xs text-gray-500 dark:text-muted-foreground">
          Priced on your volume
        </span>
      </div>
    );
  }

  /* The yearly figure on the plan record, or none where the record has no
     yearly price. Every tier on this screen is built from a record. */
  const yearly = tier.annualPrice ?? null;
  const yearlyPerMonth = yearly === null ? null : yearly / 12;
  /* A pool is one price for the whole company, so "per seat" would be wrong on
     it however many people end up using it. */
  const cadence = tier.poolSize ? 'a month' : 'per seat a month';
  const perYearWord = tier.poolSize ? 'a year' : 'a seat a year';
  const saves = yearlyPerMonth !== null && yearlyPerMonth < tier.monthlyPerSeat;

  const headline =
    billing === 'yearly' && yearlyPerMonth !== null ? yearlyPerMonth : tier.monthlyPerSeat;

  const sub = (): string => {
    if (billing === 'yearly') {
      return yearly === null
        ? 'Billed monthly · this plan has no yearly price'
        : `Billed yearly · ${formatMoney(yearly)} ${perYearWord}`;
    }
    return saves
      ? `Billed monthly · ${formatMoney(yearlyPerMonth)} a month if you pay yearly`
      : 'Billed monthly';
  };

  return (
    <div className="flex flex-col">
      <span className="text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {headline === 0 ? 'Free' : formatMoney(headline)}
        {headline === 0 ? null : (
          <span className="ml-1 text-xs font-normal text-gray-500 dark:text-muted-foreground">
            {cadence}
          </span>
        )}
      </span>
      <span className="text-xs text-gray-500 dark:text-muted-foreground">
        {headline === 0 ? 'No monthly fee' : sub()}
      </span>
    </div>
  );
};

const FeatureLine = ({ feature }: { feature: PlanFeature }) => (
  <li className="flex flex-col gap-0.5 py-1.5">
    <span className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
      <span
        aria-hidden="true"
        className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary"
      />
      <span className="min-w-0">
        {feature.label}
        {feature.readiness === 'build' ? (
          <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
            Coming
          </span>
        ) : null}
      </span>
    </span>
    {feature.detail ? (
      <span className="pl-[14px] text-xs leading-relaxed text-gray-500 dark:text-muted-foreground">
        {feature.detail}
      </span>
    ) : null}
  </li>
);

const TierCard = ({
  tier,
  product,
  billing,
  onChoose,
}: {
  tier: ProductTier;
  product: Product;
  billing: Billing;
  onChoose: () => void;
}) => {
  const quoted = tier.monthlyPerSeat === null;

  return (
    <div
      className={`flex min-w-0 flex-col gap-4 rounded-lg border bg-white p-5 dark:bg-card ${
        tier.recommended
          ? 'border-primary shadow-sm'
          : 'border-gray-200 dark:border-border'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{tier.name}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-gray-500 dark:text-muted-foreground">
            {tier.who}
          </p>
        </div>
        {tier.recommended ? (
          <span className="shrink-0 rounded-full bg-primary px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white">
            Most chosen
          </span>
        ) : null}
      </div>

      <PriceLine tier={tier} billing={billing} />

      <div className="text-xs text-gray-500 dark:text-muted-foreground">
        {tier.poolSize
          ? `${tier.poolSize.toLocaleString()} conversations a month, for the whole company`
          : tier.minimumSeats > 1
            ? `From ${tier.minimumSeats} seats`
            : 'From 1 seat'}
        {tier.builtOn ? ` · Everything in ${tier.builtOn}, plus:` : ''}
      </div>

      <ul className="flex min-w-0 flex-col divide-y divide-gray-100 dark:divide-border">
        {tier.features.map((feature) => (
          <FeatureLine key={feature.label} feature={feature} />
        ))}
      </ul>

      {quoted ? (
        <a
          className="mt-auto"
          href={SALES_MAILTO(tier.name, product.name)}
          rel="noreferrer"
        >
          <Button type="button" variant="outline" className="w-full">
            Talk to us
          </Button>
        </a>
      ) : (
        <Button type="button" className="mt-auto w-full" onClick={onChoose}>
          Choose {tier.name}
        </Button>
      )}
    </div>
  );
};

const PlansPricing = () => {
  const navigate = useNavigate();
  const [billing, setBilling] = useState<Billing>('monthly');
  const [productId, setProductId] = useState<string | null>(null);

  /* The same call the public pricing page and Change plan make, and the same
     cache entry, so the three cannot show three different prices. */
  const { data: planRows, isPending, isError } = useGetPlans();
  const live = useMemo(() => productsFromPlans((planRows as unknown[]) || []), [planRows]);

  /* The add-ons, from the server's catalogue - the same rows, and the same
     cache entry, as the Add-ons page sells from. This page used to print a
     list with prices that was typed into the portal; it holds none now, and
     says so in words when the list has not arrived (lib/addon-offer.ts). */
  const { data: addonCatalogue, isPending: addonsPending } = useQuery({
    queryKey: ['addonCatalogue'],
    queryFn: getAddonCatalogueQuiet,
    select: readCatalogue,
    retry: false,
    staleTime: 60_000,
  });
  const addOns = useMemo(
    () => addOnOffer({ catalogue: addonCatalogue, pending: addonsPending }),
    [addonCatalogue, addonsPending],
  );

  /* The plans are the records' or they are not shown. With no list from the
     server there is a sentence, and no plan and no price beside it. */
  const products = live;
  const noPriceList = priceListWords({ count: live.length, pending: isPending, failed: isError });

  const product: Product | null = products.find((p) => p.id === productId) ?? products[0] ?? null;
  /* The real saving on this product, worked out from its own records. */
  const savingPercent = annualSavingPct(product);

  /* Every priced tier lands on the same screen, because that screen is the one
     place a plan change is priced and charged by the server. */
  const goToChangePlan = () => navigate(ABSOLUTE('plan'));

  return (
    <AdminPage
      title="Plans & pricing"
      description="Everything we sell, what is in it, and what it costs."
      actions={
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 p-1 dark:border-border">
          <Button
            type="button"
            size="sm"
            variant={billing === 'monthly' ? 'default' : 'ghost'}
            onClick={() => setBilling('monthly')}
          >
            Monthly
          </Button>
          <Button
            type="button"
            size="sm"
            variant={billing === 'yearly' ? 'default' : 'ghost'}
            onClick={() => setBilling('yearly')}
          >
            {savingPercent > 0 ? `Yearly · save ${savingPercent}%` : 'Yearly'}
          </Button>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
        {/* The product switcher. Four products is too many for tabs that wrap
            on a narrow window, so these are buttons that reflow. */}
        {noPriceList ? (
          /* Amber where the list should have come and did not; plain while it
             is on its way or where there is nothing on it. */
          <p
            className={`mcm-setrow-note${noPriceList === PRICE_LIST_NOT_SENT_TEXT ? '' : ' is-info'}`}
            style={{ marginBottom: 12 }}
            data-testid="pricing-plans-words"
          >
            {noPriceList}
          </p>
        ) : null}

        <div className="mb-3 flex flex-wrap gap-2">
          {products.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProductId(p.id)}
              aria-pressed={p.id === product?.id}
              className={`rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
                p.id === product?.id
                  ? 'border-primary bg-primary/5 text-primary'
                  : 'border-gray-200 text-gray-600 hover:border-gray-300 dark:border-border dark:text-muted-foreground'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>

        {product ? (
        <SettingCard title={product.name} description={product.summary} note={product.note}>
          {/* Three tiers is the widest product now that the dialer is outbound
              only, so cards stay readable rather than being squeezed to a
              quarter of the window. */}
          <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {product.tiers.map((tier) => (
              <TierCard
                key={tier.id}
                tier={tier}
                product={product}
                billing={billing}
                onChoose={goToChangePlan}
              />
            ))}
          </div>
        </SettingCard>
        ) : null}

        {/* Only the dialer has these. Shown as its own card rather than a line
            on each tier, because the rate is the same whichever edition you
            take — and because a per-minute charge is the thing a customer most
            resents discovering later. */}
        {product?.usage?.length ? (
          <SettingCard
            title="Minutes on top of the seat"
            description="What a connected minute costs once your pooled minutes are used up."
            note="We charge on connected time only — a ring nobody answers costs nothing. Pooled minutes are shared across the whole account, so a quiet agent pays for a busy one."
          >
            {product.usage.map((rate) => (
              <SettingRow
                key={rate.label}
                label={rate.label}
                description={rate.detail}
                control={
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                    {formatRate(rate.rate)}
                    <span className="ml-1 text-xs font-normal text-gray-500 dark:text-muted-foreground">
                      a minute
                    </span>
                  </span>
                }
              />
            ))}
            {product.includedMinutesPerSeat ? (
              <SettingRow
                label="Before any of that applies"
                description={`Every seat brings ${product.includedMinutesPerSeat.toLocaleString()} connected minutes a month into a shared pool. A ten-seat floor starts with ${(product.includedMinutesPerSeat * 10).toLocaleString()} minutes before a single minute is charged.`}
              />
            ) : null}
          </SettingCard>
        ) : null}

        <SettingCard
          title="Add-ons"
          description="Extras you can put on top of any plan."
          note="Add-ons are licences on your plan, not switches on this page. They are bought, and stopped, on the Add-ons page."
        >
          {addOns.kind === 'words' ? (
            /* Amber where the list should have come and did not; plain
               guidance while it is on its way or where none is offered. */
            <p
              className={`mcm-setrow-note${addOns.text === ADD_ONS_NOT_SENT_TEXT ? '' : ' is-info'}`}
              style={{ marginTop: 10 }}
              data-testid="pricing-addons-words"
            >
              {addOns.text}
            </p>
          ) : (
            addOns.rows.map((addOn) => (
              <div key={addOn.id} data-testid="pricing-addon">
                <SettingRow
                  label={addOn.name}
                  description={addOn.unavailable ? `${addOn.summary} ${addOn.unavailable}`.trim() : addOn.summary}
                  control={
                    addOn.price ? (
                      <span
                        className="whitespace-nowrap text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100"
                        data-testid="pricing-addon-price"
                      >
                        {addOn.price}
                        <span className="ml-1 text-xs font-normal text-gray-500 dark:text-muted-foreground">
                          {addOn.priceWords}
                          {addOn.oneOff ? `, ${addOn.oneOff}` : ''}
                        </span>
                      </span>
                    ) : (
                      /* No price from the server: said in words, and no figure
                         put in its place. */
                      <span
                        className="whitespace-nowrap text-xs text-gray-500 dark:text-muted-foreground"
                        data-testid="pricing-addon-price"
                      >
                        {addOn.priceWords}
                      </span>
                    )
                  }
                />
              </div>
            ))
          )}
          <p className="py-2 text-xs text-gray-500 dark:text-muted-foreground">
            <Link to={ABSOLUTE('add-ons')} className="font-medium text-primary hover:underline">
              Open Add-ons
            </Link>{' '}
            to buy one or to see what this account already holds.
          </p>
        </SettingCard>

        <SettingCard
          title="How buying works"
          description="So nothing on this page surprises you at the till."
        >
          <SettingRow
            label="Changing your plan"
            description="Choosing a tier takes you to Change plan, where the new price is worked out on our side and charged there. Nothing on this page charges anything."
            control={
              <Button type="button" variant="outline" onClick={goToChangePlan}>
                Change plan
              </Button>
            }
          />
          <SettingRow
            label="Quoted editions"
            description="A tier that says “Talk to us” is priced on your volume rather than from a list, because the right number depends on how much you call and how many people are calling. Tell us the volume and we will price it."
          />
          <SettingRow
            label="Lines marked “Coming”"
            description="Those are being built now. They are part of the plan you are buying, but they are not something this account can use today — so do not plan around a date we have not given you."
          />
          <SettingRow
            label="What you use beyond the plan"
            description="Calls and texts outside your allowance, and calls abroad, come out of your credit balance at the published rate. The destinations page has every country."
            control={
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate('/admin-settings/calling-rates/destinations')}
              >
                Destinations and rates
              </Button>
            }
          />
        </SettingCard>
      </div>
    </AdminPage>
  );
};

export default PlansPricing;
