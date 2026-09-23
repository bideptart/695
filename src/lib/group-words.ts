/* C6's vocabulary: a ring group is a DEPARTMENT, a call queue is a CONTACT
 * CENTRE, and they are two different objects.
 *
 * They were built as one idea and the screens still mix the words, so an
 * administrator reading "queue" on one tab and "group" on the next cannot tell
 * whether they are looking at the same thing. Supervisor exists only on the
 * contact-centre side, and the word has to carry that difference.
 *
 * ROUTES AND CODE IDENTIFIERS ARE NOT TOUCHED. `/admin-settings/phone/queues`
 * stays, `department_uuid` stays, `group_type: "contact_centre"` stays. Only
 * what a person reads changes, and it changes from here so two screens cannot
 * drift apart again.
 */

import { GroupType } from "./account-role-model";

export interface GroupWords {
    /** "Department" — starts a sentence or a heading. */
    one: string;
    /** "Departments" */
    many: string;
    /** "department" — mid-sentence. */
    lower: string;
    /** "departments" */
    lowerMany: string;
    /** What a member of one is called. */
    member: string;
}

export const DEPARTMENT_WORDS: GroupWords = {
    one: "Department",
    many: "Departments",
    lower: "department",
    lowerMany: "departments",
    member: "member",
};

export const CONTACT_CENTRE_WORDS: GroupWords = {
    one: "Contact centre",
    many: "Contact centres",
    lower: "contact centre",
    lowerMany: "contact centres",
    member: "agent",
};

const OFFICE_WORDS: GroupWords = {
    one: "Office",
    many: "Offices",
    lower: "office",
    lowerMany: "offices",
    member: "member",
};

const COACHING_WORDS: GroupWords = {
    one: "Coaching team",
    many: "Coaching teams",
    lower: "coaching team",
    lowerMany: "coaching teams",
    member: "member",
};

const BY_TYPE: Record<GroupType, GroupWords> = {
    department: DEPARTMENT_WORDS,
    contact_centre: CONTACT_CENTRE_WORDS,
    office: OFFICE_WORDS,
    coaching_team: COACHING_WORDS,
};

/** The words for one kind of group. Never invents a word for a type it does
    not know — an unknown type reads as the neutral "group". */
export function wordsFor(groupType: GroupType): GroupWords {
    return (
        BY_TYPE[groupType] ?? { one: "Group", many: "Groups", lower: "group", lowerMany: "groups", member: "member" }
    );
}

/** Words the two editors must no longer show, and what to say instead. The
    label sweep test reads this, so adding a row here makes the test demand it. */
export const RETIRED_WORDS: ReadonlyArray<{ was: string; now: string }> = [
    { was: "Call Queue", now: CONTACT_CENTRE_WORDS.one },
    { was: "Call Queues", now: CONTACT_CENTRE_WORDS.many },
    { was: "Ring Group", now: DEPARTMENT_WORDS.one },
    { was: "Ring Groups", now: DEPARTMENT_WORDS.many },
];

export default wordsFor;
