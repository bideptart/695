import LogoIcon from '@/assets/images/LogoIcon.svg';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PricingDropDown from './dropdown';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useGetPlans } from '@/hooks/common';
import PlanCards from './plan-cards';
import CompareTable from './compare-table';
import AiAgentBand from './ai-agent-band';
import { isCatalogueOnly, withCatalogueLines } from '@/lib/pricing-fallback';
import './pricing.css';
import {
  initialProduct,
  orderPlans,
  publicTabSlug,
  showsPriceList,
  signupBase,
  TALK_TO_SALES_PATH,
  trialDays,
  visibleProducts,
  type Cycle,
  type PricingPlan,
  type ProductLine,
} from '@/lib/pricing-cards';

/* Which sign-up the plan buttons open. The new get-started flow is the
   default since 11 Sep 2026; the older /sign-up stays as a backup and can be
   forced per browser with localStorage.signup_v2 = 'off' ('on' forces new). */
const SIGNUP_V2_DEFAULT = true;
const signupPath = (): string => {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem('signup_v2');
  } catch {
    stored = null;
  }
  return signupBase(stored, SIGNUP_V2_DEFAULT);
};
import { getEnv } from '@/lib/utils';
import { useOrganization } from '@/hooks/use-organisation';

export type PricingDropdownKey = 'virtual_phone' | 'international_calling' | 'sms' | 'learn';

const Pricing = () => {
  const navigate = useNavigate();
  const { mainSiteInfo } = useOrganization();
  const [dropDown, setDropDown] = useState({
    virtual_phone: false,
    international_calling: false,
    sms: false,
    learn: false,
  });
  const [cycle, setCycle] = useState<Cycle>('MONTHLY');
  const [menuOpen, setMenuOpen] = useState(false);
  const compareRef = useRef<HTMLDivElement>(null);
  const { data: planRecords, isLoading } = useGetPlans();
  /* The records, plus a catalogue line for any of the four tabs that has no
     purchasable record yet (see pricing-fallback.ts). */
  const planData = useMemo(() => withCatalogueLines(planRecords as PricingPlan[] | undefined), [planRecords]);
  /* Which product tab is open lives in the query string, so a link can open a
     tab, the back button walks the tabs and a reload lands where it left off.
     Every other parameter is carried through untouched - ?planId= deep links
     into a plan still work, and a planId with no ?product= beside it opens the
     tab that plan lives in. */
  const [params, setParams] = useSearchParams();
  const product = useMemo(
    () => initialProduct(params.get('product'), params.get('planId'), (planData as PricingPlan[] | undefined) || []),
    [params, planData],
  );
  const products = useMemo(
    () => visibleProducts((planData as PricingPlan[] | undefined) || []),
    [planData],
  );
  const openProduct = (next: ProductLine) => {
    const merged = new URLSearchParams(params);
    merged.set('product', publicTabSlug(next));
    setParams(merged, { replace: false });
  };
  /* Only the plans the admin shows, in the admin's order: the header's trial
     button and the compare table's badge follow the cards, so a plan hidden
     from the page never leaks into either. */
  const livePlans = orderPlans((planData as PricingPlan[] | undefined) || []);
  const trialPlan = livePlans.find((p) => trialDays(p) > 0) || null;
  const toggleDropdown = (key: PricingDropdownKey) => {
    setDropDown((prevState) => ({
      ...prevState,
      virtual_phone: key === 'virtual_phone' ? !prevState.virtual_phone : false,
      international_calling:
        key === 'international_calling' ? !prevState.international_calling : false,
      sms: key === 'sms' ? !prevState.sms : false,
      learn: key === 'learn' ? !prevState.learn : false,
    }));
  };

  return (
    <>
      <div className="w-full bg-white pricing-page">
        {/* header */}
        <div className="mx-auto w-full px-8">
          <header className="bg-white py-8">
            <nav className="flex items-center justify-between flex-row gap-6" aria-label="Global">
              {/* logo */}
              <div className="flex flex-1">
                <a className="h-8 cursor-pointer" onClick={() => navigate('/')}>
                  <img
                    src={
                      mainSiteInfo?.small_logo
                        ? `${getEnv().VITE_API_BASE_URL}/${mainSiteInfo?.small_logo}`
                        : LogoIcon
                    }
                    alt="Logo"
                    className="h-full"
                  />
                </a>
              </div>
              {/* logo */}

              {/* mobile toggle button */}
              <div className="flex md:hidden">
                <button
                  type="button"
                  className="-m-2.5 inline-flex items-center justify-center rounded-md p-2.5 "
                  aria-expanded={menuOpen}
                  aria-controls="pricing-mobile-menu"
                  onClick={() => setMenuOpen((v) => !v)}
                >
                  <span className="sr-only">Open main menu</span>
                  <svg
                    className="h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth="1.5"
                    stroke="currentColor"
                    aria-hidden="true"
                    data-slot="icon"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
                    />
                  </svg>
                </button>
              </div>
              {/* mobile toggle button */}

              {/* menus */}
              <div className="hidden md:flex md:gap-8">
                <div className="relative">
                  <button
                    type="button"
                    className="cursor-pointer flex items-center gap-x-1 text-sm font-semibold leading-6  hover:text-primary focus:text-primary"
                    aria-expanded="true"
                    onClick={() => toggleDropdown('virtual_phone')}
                  >
                    Virtual Phone Numbers
                    <svg
                      className="h-5 w-5 flex-none text-gray-400"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                      data-slot="icon"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  <PricingDropDown isDropDownOpen={dropDown.virtual_phone} />
                </div>
                <div className="relative">
                  <button
                    type="button"
                    className="cursor-pointer flex items-center gap-x-1 text-sm font-semibold leading-6  hover:text-primary focus:text-primary"
                    aria-expanded="true"
                    onClick={() => toggleDropdown('international_calling')}
                  >
                    International Calling
                    <svg
                      className="h-5 w-5 flex-none text-gray-400"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                      data-slot="icon"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  <PricingDropDown isDropDownOpen={dropDown.international_calling} />
                </div>
                <div className="relative">
                  <button
                    type="button"
                    className="cursor-pointer flex items-center gap-x-1 text-sm font-semibold leading-6  hover:text-primary focus:text-primary"
                    aria-expanded="true"
                    onClick={() => toggleDropdown('sms')}
                  >
                    SMS
                    <svg
                      className="h-5 w-5 flex-none text-gray-400"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                      data-slot="icon"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  <PricingDropDown isDropDownOpen={dropDown.sms} />
                </div>
                <div className="cursor-pointer text-sm font-semibold leading-6  hover:text-primary focus:text-primary">
                  International Top-Up
                </div>
                <div className="relative">
                  <button
                    type="button"
                    className="cursor-pointer flex items-center gap-x-1 text-sm font-semibold leading-6  hover:text-primary focus:text-primary"
                    aria-expanded="true"
                    onClick={() => toggleDropdown('learn')}
                  >
                    Learn
                    <svg
                      className="h-5 w-5 flex-none text-gray-400"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                      data-slot="icon"
                    >
                      <path
                        fillRule="evenodd"
                        d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  <PricingDropDown isDropDownOpen={dropDown.learn} />
                </div>
              </div>
              {/* menus */}

              {/* actions */}
              <div className="hidden md:flex md:items-center md:gap-3">
                <Button variant={'outline'} onClick={() => navigate('/')}>
                  Login
                </Button>
                {trialPlan && (
                  <Button
                    className="bg-primary text-white hover:bg-primary/90"
                    onClick={() =>
                      navigate(`${signupPath()}?planId=${encodeURIComponent(trialPlan.uuid)}&isTrial=true`)
                    }
                  >
                    Try free for {trialDays(trialPlan)} days
                  </Button>
                )}
              </div>
              {/* actions */}
            </nav>
            {menuOpen && (
              <div id="pricing-mobile-menu" className="md:hidden border-t border-gray-100 px-4 py-4 flex flex-col gap-3">
                <button type="button" className="text-left text-sm font-semibold py-2" onClick={() => { setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Plans</button>
                {showsPriceList(product) && (
                  <button type="button" className="text-left text-sm font-semibold py-2" onClick={() => { setMenuOpen(false); compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Compare features</button>
                )}
                <button type="button" className="text-left text-sm font-semibold py-2" onClick={() => navigate(TALK_TO_SALES_PATH)}>Talk to sales</button>
                <Button variant={'outline'} className="w-full" onClick={() => navigate('/')}>Login</Button>
                {trialPlan && (
                  <Button className="w-full bg-primary text-white hover:bg-primary/90" onClick={() => navigate(`${signupPath()}?planId=${encodeURIComponent(trialPlan.uuid)}&isTrial=true`)}>
                    Try free for {trialDays(trialPlan)} days
                  </Button>
                )}
              </div>
            )}
          </header>
        </div>
        {/* header */}

        {/* content */}
        <div className="relative">
          {/* background
              The tinted band behind the heading, the product tabs and the
              billing switch. Its height and the pull-up below it are one
              measurement in two places: the band is 352px and the content is
              lifted 336px, which puts the content 16px below the band's top
              edge and leaves the band ending clear of the billing switch.
              Change one number and the other has to move with it, or the band
              cuts through the switch - which is what it did while it was still
              320/304, sized for a shorter tab strip. */}
          <div className="bg-ucass-primary-100">
            <div className="mx-auto w-full px-8">
              <div className="flex justify-center p-8 min-h-[352px]"></div>
            </div>
          </div>
          {/* background */}

          {/* pricing */}
          <div className="relative -mt-[336px] w-full">
            <div className="mx-auto w-full min-w-0 px-4 md:px-8 pt-4 gap-5 flex flex-col">
              <PlanCards
                plans={planData}
                isLoading={isLoading}
                cycle={cycle}
                onCycle={setCycle}
                product={product}
                products={products}
                onProduct={openProduct}
                signupBase={signupPath()}
                onCompare={() => compareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              />
              {!showsPriceList(product) && (
                <>
                  <div className="h-4" />
                  <AiAgentBand />
                </>
              )}
              <div className="h-8" />
              {/* A catalogue-only line has no records to compare, so it has no table. */}
              {showsPriceList(product) && !isCatalogueOnly(planData, product) && (
                <div ref={compareRef} className="w-full min-w-0 scroll-mt-6">
                  <CompareTable plans={planData} product={product} cycle={cycle} />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default Pricing;
