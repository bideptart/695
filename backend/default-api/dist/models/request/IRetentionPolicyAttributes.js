"use strict";
/* One retention rule: what kind of data, over which slice of the company, kept
 * for how long, reachable for how long, and whether a hold stops it going.
 *
 * The two day-counts are deliberately separate. `retain_days` is how long the
 * data EXISTS; `access_days` is how long it is REACHABLE from the product. A
 * customer may want seven years of the first and forty-five days of the second,
 * and collapsing them into one number is the mistake this shape exists to stop.
 */
Object.defineProperty(exports, "__esModule", { value: true });
