/* Stub for @/router/route-prefetch in node tests.
 *
 * The real module maps every route to a dynamic import, so bundling anything
 * that touches it drags the entire application — and with it every .png and
 * .svg — into a test that only wants one menu builder. The handlers are hover
 * and focus prefetch hints; nothing a menu's `visible` flag depends on. */
exports.prefetchRoute = () => {};
exports.getRoutePrefetchHandlers = () => ({});
