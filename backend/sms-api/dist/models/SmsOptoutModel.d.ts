import mongoose from "mongoose";
/**
 * A customer's opt-out from texts on one of our numbers.
 *
 * US carriers require STOP to work on every A2P message, and the FCC's revocation
 * rule (in force 11 Apr 2026) makes it mandatory that a STOP takes effect and no
 * further messages go out. Nothing in the platform reacted to STOP before this;
 * every campaign was even registered declaring subscriberOptout:false. This
 * collection is the list a send now checks and an inbound STOP now writes.
 *
 * Keyed by the pair (our_number, customer_number): a customer opts out from the
 * specific number they texted, which is exactly the scope carriers enforce, so a
 * STOP to the support line does not silence the billing line and vice versa.
 */
export interface ISmsOptoutAttributes {
    our_number: string;
    customer_number: string;
    company_uuid: string | null;
    opted_out: boolean;
    source: string | null;
    last_keyword: string | null;
}
export declare const SmsOptoutModel: mongoose.Model<any, {}, {}, {}, any, any> | mongoose.Model<ISmsOptoutAttributes, {}, {}, {}, mongoose.Document<unknown, {}, ISmsOptoutAttributes, {}, {}> & ISmsOptoutAttributes & {
    _id: mongoose.Types.ObjectId;
} & {
    __v: number;
}, any>;
export default SmsOptoutModel;
