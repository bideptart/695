                if (deletedIvrUuid) {
                    /* MCM_D6_DELETE_KEEPS_ROUTING_V1: empty only the slots that named this menu; forward_call_actions is the NUMBER's whole routing record. */
                    const d6Helpers = require("../../helpers/removalRouting");
                    const d6Strip = typeof d6Helpers.stripTargetFromNumberRouting === "function"
                        ? d6Helpers.stripTargetFromNumberRouting
                        : d6Helpers.stripExtensionFromNumberRouting;
                    const d6Rows = yield database_1.sequelize.query(`
                        SELECT uuid, forward_call_actions
                        FROM did_numbers
                        WHERE company_uuid = :company_uuid
                            AND deleted_at IS NULL
                            AND forward_call_actions IS NOT NULL
                            AND forward_call_actions <> ''
                            AND CAST(forward_call_actions AS CHAR) LIKE :needle
                        `, {
                        replacements: { company_uuid, needle: `%${deletedIvrUuid}%` },
                        type: sequelize_1.QueryTypes.SELECT,
                    });
                    for (const d6Row of d6Rows) {
                        const d6Result = d6Strip(d6Row.forward_call_actions, deletedIvrUuid);
                        if (!d6Result.changed)
                            continue;
                        yield DIDNumber_1.default.update({ forward_call_actions: JSON.stringify(d6Result.value) }, { where: { uuid: d6Row.uuid, company_uuid } });
                        console.log(`TenantController.ivrDelete: took menu ${deletedIvrUuid} out of number ${d6Row.uuid}:`, JSON.stringify(d6Result.cleared));
                    }
                }
