/* Emptying the routing slots that named a contact centre, before it goes.
 *
 * Deleting a queue used to clean up nothing at all: campaign-api's
 * `QueueRepository.delete` is a `findOneAndDelete` on the Mongo `queues`
 * collection and stops there. Everything that pointed at the queue was left
 * pointing at an id that no longer resolves.
 *
 * THE ORDER IS THE DESIGN. The references are emptied FIRST and the queue is
 * deleted LAST, and within the clean-up every store is READ before any store
 * is WRITTEN. Three different databases are involved -- the central MySQL, a
 * per-tenant MySQL schema and Mongo -- and there is no transaction that spans
 * them, so the honest goal is not atomicity but a failure that leaves a state
 * somebody can see and repair.
 *
 * WHAT THIS GUARANTEES
 *   - A read that fails aborts before anything is written, and the queue is
 *     still there. Nothing is lost and nothing dangles.
 *   - A write that fails aborts before the queue is deleted. The queue is
 *     still there, some slots that named it are now empty, and an admin can
 *     see both. Running the delete again finishes the job, because every step
 *     is idempotent: a slot that is already empty reports `changed: false`
 *     and is not written a second time.
 *   - The queue delete runs only after every clean-up write has succeeded, so
 *     "queue gone, references dangling" -- the state that exists on live data
 *     today -- cannot be produced by a mid-way failure.
 *
 * WHAT IT DOES NOT GUARANTEE
 *   - It is NOT atomic and cannot be. If the campaign-api delete fails after
 *     the clean-up succeeded, the queue survives with nothing pointing at it.
 *     That is visible (the queue is in the list, its number pool is empty) and
 *     repairable (delete it again, or point the numbers back).
 *   - It does not touch queue MEMBERSHIP -- Mongo `agents`, `tiers`,
 *     `queue_last_agents`. Those are seats, not routing, and 95 orphaned agent
 *     rows already exist on 104.194.8.181 from earlier deletes. A separate row.
 *   - It does not reach any store outside this company.
 */

import { sequelize } from "@/config/database";
import { QueryTypes } from "sequelize";
import QueueModel from "@/models/QueueModel";
import {
    QueueCleanupReport,
    emptyCleanupReport,
    isSafeSchemaName,
    stripTargetFromDepartmentRouting,
    stripTargetFromMenu,
    stripTargetFromQueueSettings,
} from "@/helpers/queueRemoval";
import * as removalRouting from "@/helpers/removalRouting";

/* The LIVE compiled helper still exports only the old name. Either is taken,
   so a rename can never stop a delete. Same guard the D6 dist blocks use. */
const stripTargetFromNumberRouting =
    (removalRouting as any).stripTargetFromNumberRouting
    ?? (removalRouting as any).stripExtensionFromNumberRouting;

export interface QueueCleanupRequest {
    queueId: string;
    company_uuid: string;
    /** The company's tenant schema, where its menus and departments live. */
    db_name?: string;
}

interface PendingWrite {
    run: () => Promise<void>;
    note: () => void;
}

/* The prefilter is a broad text match. The pure strip functions decide which
   slots actually name the queue; SQL only has to narrow the read. */
const NEEDLE = (queueId: string) => `%${queueId}%`;

export async function cleanUpQueueReferences(
    request: QueueCleanupRequest,
    deps: { sequelize?: any; QueueModel?: any } = {},
): Promise<QueueCleanupReport> {
    const db = deps.sequelize ?? sequelize;
    const queues = deps.QueueModel ?? QueueModel;
    const report = emptyCleanupReport();

    const queueId = String(request?.queueId ?? "").trim();
    const company_uuid = String(request?.company_uuid ?? "").trim();
    if (!queueId || !company_uuid) return report;

    const schema = request?.db_name;
    const tenantUsable = isSafeSchemaName(schema);
    const writes: PendingWrite[] = [];

    /* ---------- phase 1: read everything, write nothing ---------- */

    const numbers: any[] = await db.query(
        `
            SELECT uuid, forward_call_actions
            FROM did_numbers
            WHERE company_uuid = :company_uuid
                AND deleted_at IS NULL
                AND forward_call_actions IS NOT NULL
                AND forward_call_actions <> ''
                AND CAST(forward_call_actions AS CHAR) LIKE :needle
        `,
        { replacements: { company_uuid, needle: NEEDLE(queueId) }, type: QueryTypes.SELECT },
    );

    for (const row of numbers) {
        const result = stripTargetFromNumberRouting(row.forward_call_actions, queueId);
        if (!result.changed) continue;
        const payload = JSON.stringify(result.value);
        writes.push({
            run: async () => {
                await db.query(
                    `
                        UPDATE did_numbers
                        SET forward_call_actions = :forward_call_actions
                        WHERE uuid = :uuid AND company_uuid = :company_uuid AND deleted_at IS NULL
                    `,
                    {
                        replacements: { uuid: row.uuid, company_uuid, forward_call_actions: payload },
                        type: QueryTypes.UPDATE,
                    },
                );
            },
            note: () => report.numbers.push({ uuid: String(row.uuid), cleared: result.cleared }),
        });
    }

    if (tenantUsable) {
        /* The schema name is an identifier, so it cannot be bound. It comes
           from the signed-in company's own row and is checked against
           [A-Za-z0-9_] before it gets here.

           No `deleted_at IS NULL` here, unlike did_numbers: NONE of the 83
           tenant schemas on 104.194.8.181 has a deleted_at column on `ivrs`
           or on `ring_groups` (0 of 83, against a control of 83 schemas that
           have the tables and 1 for did_numbers.deleted_at). Menus and
           departments are hard-deleted, so there are no soft-deleted rows to
           leave alone -- and naming the column would make every clean-up
           throw. */
        const menus: any[] = await db.query(
            `
                SELECT uuid, ivr_option, generic_keys, settings
                FROM \`${schema}\`.\`ivrs\`
                WHERE CAST(ivr_option AS CHAR) LIKE :needle
                    OR CAST(generic_keys AS CHAR) LIKE :needle
                    OR CAST(settings AS CHAR) LIKE :needle
            `,
            { replacements: { needle: NEEDLE(queueId) }, type: QueryTypes.SELECT },
        );

        for (const row of menus) {
            const result = stripTargetFromMenu(row, queueId);
            if (!result.changed) continue;
            const sets = result.changedColumns.map((column) => `\`${column}\` = :${column}`).join(", ");
            const values: Record<string, any> = { uuid: row.uuid };
            for (const column of result.changedColumns) {
                values[column] = JSON.stringify((result as any)[column]);
            }
            writes.push({
                run: async () => {
                    await db.query(
                        `UPDATE \`${schema}\`.\`ivrs\` SET ${sets} WHERE uuid = :uuid`,
                        { replacements: values, type: QueryTypes.UPDATE },
                    );
                },
                note: () => report.menus.push({ uuid: String(row.uuid), cleared: result.cleared }),
            });
        }

        const departments: any[] = await db.query(
            `
                SELECT uuid, forward_call_actions
                FROM \`${schema}\`.\`ring_groups\`
                WHERE forward_call_actions IS NOT NULL
                    AND CAST(forward_call_actions AS CHAR) LIKE :needle
            `,
            { replacements: { needle: NEEDLE(queueId) }, type: QueryTypes.SELECT },
        );

        for (const row of departments) {
            const result = stripTargetFromDepartmentRouting(row.forward_call_actions, queueId);
            if (!result.changed) continue;
            const payload = JSON.stringify(result.value);
            writes.push({
                run: async () => {
                    await db.query(
                        `
                            UPDATE \`${schema}\`.\`ring_groups\`
                            SET forward_call_actions = :forward_call_actions
                            WHERE uuid = :uuid
                        `,
                        {
                            replacements: { uuid: row.uuid, forward_call_actions: payload },
                            type: QueryTypes.UPDATE,
                        },
                    );
                },
                note: () => report.departments.push({ uuid: String(row.uuid), cleared: result.cleared }),
            });
        }
    }

    /* Other contact centres in the same company. A queue's own record names
       its own id in several places by design, so it is excluded. */
    const otherQueues: any[] = await queues
        .find({ company_uuid, _id: { $ne: queueId } })
        .select("_id settings")
        .lean();

    for (const row of Array.isArray(otherQueues) ? otherQueues : []) {
        const result = stripTargetFromQueueSettings(row?.settings, queueId);
        if (!result.changed) continue;
        writes.push({
            run: async () => {
                await queues.updateOne({ _id: row._id }, { $set: { settings: result.value } });
            },
            note: () => report.queues.push({ id: String(row._id), cleared: result.cleared }),
        });
    }

    /* ---------- phase 2: write ---------- */

    for (const write of writes) {
        await write.run();
        write.note();
    }

    return report;
}
