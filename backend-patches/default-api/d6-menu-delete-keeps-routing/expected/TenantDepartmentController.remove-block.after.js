                /* MCM_D6_DELETE_KEEPS_ROUTING_V1: empty only the slots that named this department; forward_call_actions is the NUMBER's whole routing record. */
                const d6DepartmentUuid = String(uuid !== null && uuid !== void 0 ? uuid : "").trim();
                const d6QueryTypes = require("sequelize").QueryTypes;
                if (d6DepartmentUuid) {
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
                        replacements: { company_uuid, needle: `%${d6DepartmentUuid}%` },
                        type: d6QueryTypes.SELECT,
                    });
                    for (const d6Row of d6Rows) {
                        const d6Result = d6Strip(d6Row.forward_call_actions, d6DepartmentUuid);
                        if (!d6Result.changed)
                            continue;
                        yield database_1.sequelize.query(`
                            UPDATE did_numbers
                            SET forward_call_actions = :forward_call_actions
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                        `, {
                            replacements: {
                                uuid: d6Row.uuid,
                                company_uuid,
                                forward_call_actions: JSON.stringify(d6Result.value),
                            },
                            type: d6QueryTypes.UPDATE,
                        });
                        console.log(`TenantDepartmentController.remove: took department ${d6DepartmentUuid} out of number ${d6Row.uuid}:`, JSON.stringify(d6Result.cleared));
                    }
                }
                /* The clean-up is BEFORE the delete: a failure leaves the department alive and the numbers repairable, not the department gone and the numbers dangling. */
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `department/delete/${uuid}`, // Tenant API endpoint
                "DELETE", {}, req === null || req === void 0 ? void 0 : req.auth);
