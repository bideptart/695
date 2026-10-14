/* Move the chosen companies to Stripe test or live: what it would mean, the
 * administrator's confirmation, then the switch. Heading (the shared
 * drawer's), one scrolling body, and the action bar docked under it.
 */
import { useId, useState } from "react";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { GuardFields, SwitchFooter } from "./SwitchRunner";
import { useSwitchRunner } from "./useSwitchRunner";
import { MODE_WORD, type Guard, type Mode } from "./paymentModes";

const SwitchCompaniesDrawer = ({ orgUuid, companyUuids, to }: { orgUuid: string; companyUuids: string[]; to: Mode; drawerConfig?: unknown }) => {
  const dispatch = useDispatch();
  const id = useId();
  const [guard, setGuard] = useState<Guard>({ confirm: "", reason: "", password: "" });
  const needPassword = to === "live";
  const { body, bar } = useSwitchRunner({ orgUuid, companyUuids, to, guard, needPassword });

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="switch-companies">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-5 pt-1 sm:px-5">
        <p className="text-[12.5px]! leading-[18px] text-grey-700">
          {to === "live"
            ? "In live mode a company's payments are real money. Its test cards and test customer are kept aside, and come back if it is moved to test again."
            : "In test mode a company pays with Stripe's test cards and no real money moves. Its live cards and live customer are kept aside, and come back if it is moved to live again."}
        </p>
        {body}
        {bar.done ? null : <GuardFields mode={to} guard={guard} onChange={setGuard} needPassword={needPassword} idPrefix={id} />}
      </div>
      <SwitchFooter bar={{ ...bar, label: bar.label || `Move to ${MODE_WORD[to].toLowerCase()}` }} onClose={() => dispatch(setCloseDrawer())} />
    </div>
  );
};

export default SwitchCompaniesDrawer;
