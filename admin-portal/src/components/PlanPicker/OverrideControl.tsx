/* How one plan sells one add-on, as a control: Add-on / Included / Not sold,
 * and - for "Add-on" - an optional own price.
 *
 * One control for the three places it is set: the add-on form's table of
 * plans, the plan form's list of add-ons, and the Add-ons by plan grid. It is
 * three radio buttons under a visible label each, so the keyboard works as it
 * does on any radio group (Tab in, arrows to move), and the choice is said in
 * words whichever is on.
 */
import { OVERRIDE_STATES, type OverrideState } from "@/lib/addonPlanTable";

export interface OverrideControlProps {
  /* A name no other control on the page has: the radio group's. */
  name: string;
  /* What is being set, for a screen reader: "How Starter sells Fax line". */
  label: string;
  state: OverrideState;
  ownPrice: string;
  onState: (state: OverrideState) => void;
  onOwnPrice: (typed: string) => void;
  /* The own price is not a price. */
  invalid?: boolean;
  disabled?: boolean;
  /* The add-on's own price, shown in the empty own-price box: what applies
     when the plan is given none of its own. */
  defaultPrice?: string;
  /* Smaller, for a grid of many: the same three choices and the same own-price
     box (still shown only for "Add-on"), a size down. */
  compact?: boolean;
}

const OverrideControl = ({ name, label, state, ownPrice, onState, onOwnPrice, invalid = false, disabled = false, defaultPrice = "", compact = false }: OverrideControlProps) => (
  /* `relative`: the radio buttons are hidden by being taken out of the flow,
     and something taken out of the flow belongs to the nearest positioned box
     above it. Without one here they belong to the page, and a long list of
     these controls inside a scrolling box makes the PAGE scroll. */
  <div className={`relative flex min-w-0 flex-col ${compact ? "gap-1" : "gap-1.5"}`}>
    <div role="radiogroup" aria-label={label} className={`inline-flex max-w-full flex-wrap self-start overflow-hidden rounded-lg border border-grey-400 ${disabled ? "opacity-60" : ""}`}>
      {OVERRIDE_STATES.map((option) => {
        const on = state === option.value;
        return (
          <label
            key={option.value}
            title={option.hint}
            className={`border-r border-grey-400 font-semibold last:border-r-0 ${compact ? "px-2 py-0.5 text-[11.5px] leading-5" : "px-2.5 py-1 text-[12px]"} focus-within:ring-2 focus-within:ring-primary/40 ${disabled ? "cursor-not-allowed" : "cursor-pointer"} ${on ? "bg-primary text-white" : "bg-white text-grey-900 hover:bg-primary/5"}`}
          >
            <input type="radio" name={name} className="sr-only" checked={on} disabled={disabled} onChange={() => onState(option.value)} />
            {option.label}
          </label>
        );
      })}
    </div>
    {state === "ADD_ON" ? (
      <label className={`flex items-center gap-1.5 text-grey-800 ${compact ? "text-[11.5px]" : "text-[12px]"}`}>
        <span className="whitespace-nowrap">Own price $</span>
        <input
          type="text"
          inputMode="decimal"
          value={ownPrice}
          disabled={disabled}
          onChange={(event) => onOwnPrice(event.target.value)}
          placeholder={defaultPrice || "the add-on's own"}
          aria-label={`${label}: own price. Empty: the add-on's own price.`}
          aria-invalid={invalid}
          className={`min-w-0 rounded-md border bg-white text-grey-900 ${compact ? "w-28 px-1.5 py-0.5 text-[11.5px]" : "w-32 px-2 py-1 text-[12px]"} placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none disabled:bg-grey-300 ${invalid ? "border-red" : "border-grey-400"}`}
        />
      </label>
    ) : null}
  </div>
);

export default OverrideControl;
