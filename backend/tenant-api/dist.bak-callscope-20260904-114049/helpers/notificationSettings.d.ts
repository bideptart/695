export declare const NOTIFICATION_EVENTS: readonly string[];
export declare const NOTIFICATION_CHANNELS: readonly string[];
export interface ChannelChoice {
    email: boolean;
    socket: boolean;
    sms: boolean;
    push: boolean;
    phone?: string;
}
export type NotificationSettings = {
    [event: string]: ChannelChoice;
};
export declare const asChannelFlag: (value: any) => boolean;
export declare const parseJsonIfString: (raw: any) => any;
export declare const normaliseChannelChoice: (value: any) => ChannelChoice;
/**
 * The flat shape, from whatever is stored or posted.
 *
 * Accepts: the flat object; the old `{ notification_settings: {...} }` wrapper (any
 * depth up to MAX_WRAPPER_DEPTH); either of those as a JSON string. Keeps every key
 * whose value looks like a channel choice - the four known events and any other the
 * caller stores (notification-api reads by type name, so an extra event such as
 * `security_alert` must survive). Returns null when there is nothing usable at all:
 * null, undefined, "", a non-object, or an object with no choice in it.
 */
export declare const flattenNotificationSettings: (raw: any) => NotificationSettings | null;
export declare const isLegacyNestedShape: (raw: any) => boolean;
export declare const channelsCarriedByPayload: (payload: any) => ChannelChoice;
/**
 * The `notification_settings` object to send to notification-api for one event.
 *
 * The person's flat choices, with the entry for `type` guaranteed present: their own
 * choice when they made one, otherwise every channel the payload carries. That
 * fallback is the rule default-api's SmsController has always applied to an event a
 * person never set; it is what "no preference" has meant on this platform, so a
 * person who never opened the Notifications page keeps getting voicemail emails.
 *
 * Pass `fallback` to use a different rule for the unset case (for example, nothing
 * at all: `{ email: false, socket: false, sms: false, push: false }`).
 */
export declare const notificationSettingsForSend: (raw: any, type: string, payload?: any, fallback?: ChannelChoice) => NotificationSettings;
export declare const smsRecipientFor: (raw: any, type: string, accountPhone?: string | null) => string;
