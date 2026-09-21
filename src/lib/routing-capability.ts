/* Which closed-hours control an editor is allowed to show, and why.
 *
 * There is exactly one rule here and all three editors - office, department and
 * contact centre - read it, so the question "who owns closed hours on this
 * screen" cannot be answered three different ways.
 *
 * The rule that matters: a working control is never replaced by an inert one.
 * `closed_hour_action` is the field the live switch actually reads today.
 * `routing_options` is read by nothing until the C13 switch patch is installed.
 * So until the server SAYS it reads routing_options, the legacy picker stays
 * visible and authoritative exactly as it is on main, and the Open/Closed panel
 * is shown read-only behind a label that says so. Absent means false: a server
 * that has never heard of this flag is a server that does not read the field.
 */

export const ROUTING_OPTIONS_CAPABILITY = 'routing_options';

/* Said on screen wherever the panel is visible but inert. */
export const ROUTING_OPTIONS_PENDING_LABEL = 'Available after the next release';

export const ROUTING_OPTIONS_PENDING_NOTE =
  'Open and Closed routing is not switched on yet. This is a preview: nothing here is saved, and closed-hours calls follow the "when we are closed" setting in the opening-hours dialog. It becomes editable once the release that reads it is installed.';

export interface ClosedHoursControls {
  /* The legacy `closed_hour_action` picker inside the opening-hours dialog. */
  legacyPickerVisible: boolean;
  /* The Open/Closed panel. */
  panelVisible: boolean;
  panelReadOnly: boolean;
  /* Whether a save may carry `routing_options` at all. */
  writesRoutingOptions: boolean;
  /* Whether a save must ALSO write the equivalent legacy field. */
  writesLegacyAction: boolean;
  note: string;
}

/* The whole decision, in one place. Exactly one control is ever authoritative:
   when the capability is off the legacy picker is it, and when it is on the
   panel is it. */
export const closedHoursControls = (capable: boolean): ClosedHoursControls =>
  capable
    ? {
        legacyPickerVisible: false,
        panelVisible: true,
        panelReadOnly: false,
        writesRoutingOptions: true,
        /* Dual-write. The generator still falls back to closed_hour_action, so
           rolling the switch patch back must not strand an object with no
           closed-hours behaviour at all. */
        writesLegacyAction: true,
        note: '',
      }
    : {
        legacyPickerVisible: true,
        panelVisible: true,
        panelReadOnly: true,
        writesRoutingOptions: false,
        writesLegacyAction: true,
        note: ROUTING_OPTIONS_PENDING_NOTE,
      };

/* How many closed-hours controls an admin can actually act on. The editors are
   asserted against this: it must be 1 in every capability state. */
export const activeClosedHoursControlCount = (controls: ClosedHoursControls): number =>
  (controls.legacyPickerVisible ? 1 : 0) + (controls.panelVisible && !controls.panelReadOnly ? 1 : 0);

const isObject = (value: any): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/* Does the server say it reads `routing_options` on an office policy?
 *
 * Two readings, both from the server's own contract, so the flag cannot drift
 * from what the API will actually accept:
 *   - the explicit `capabilities.routing_options` the C13 patch adds, and
 *   - `allowed_root_keys` on the operational_hours section, which is the list
 *     the validator itself refuses against.
 * Anything missing, unparseable or not literally true reads as false.
 */
export const readRoutingOptionsCapability = (catalog: any): boolean => {
  if (!isObject(catalog)) return false;
  const sections = catalog.office_sections;
  if (!Array.isArray(sections)) return false;
  const hours = sections.find(
    (section: any) => isObject(section) && String(section.section ?? '') === 'operational_hours',
  );
  if (!isObject(hours)) return false;

  const explicit = isObject(hours.capabilities)
    ? hours.capabilities[ROUTING_OPTIONS_CAPABILITY]
    : undefined;
  if (explicit === true) return true;
  if (explicit !== undefined) return false;

  return (
    Array.isArray(hours.allowed_root_keys) &&
    hours.allowed_root_keys.some((key: any) => String(key) === ROUTING_OPTIONS_CAPABILITY)
  );
};

/* The legacy `closed_hour_action` equivalent of a closed configuration, so a
   dual-write keeps the field the switch reads today in step with the panel.
   Returns null when the closed half names no single destination, because an
   invented one would be worse than leaving the existing answer alone. */
export const legacyActionFromRouting = (routing: any): Record<string, any> | null => {
  if (!isObject(routing)) return null;
  const closed = isObject(routing.closed) ? routing.closed : null;
  if (!closed) return null;

  const first = String(closed.first_action ?? '').trim().toUpperCase();
  const destination =
    first === 'MENU'
      ? (isObject(closed.menu) ? closed.menu : null) ?? (isObject(closed.fallback) ? closed.fallback : null)
      : (isObject(closed.fallback) ? closed.fallback : null);

  /* Ringing several people has no legacy equivalent - the old field holds one
     destination - so the legacy answer is left exactly as the admin had it. */
  if (!destination) return null;
  const type = String(destination.type ?? '').trim().toUpperCase();
  const value = String(destination.value ?? '').trim();
  if (!type || !value) return null;
  const label = String(destination.label ?? '').trim();

  return {
    enabled: true,
    type,
    value,
    label,
    type_label: label,
    value_label: label,
  };
};
