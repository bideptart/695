/* Whether the Licensing entry is offered in the admin menu. Kept in its own
   tiny file so the sidebar does not pull the whole screen into its bundle. */
export const LICENSING_LISTED: boolean = import.meta.env.MODE !== 'production' || import.meta.env.VITE_LICENSING_ENABLED === '1';
