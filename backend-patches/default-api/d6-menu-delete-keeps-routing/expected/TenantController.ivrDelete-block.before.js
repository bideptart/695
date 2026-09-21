                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "ivr/delete", // Tenant API endpoint
                "DELETE", listIvr, // Data if it's a POST request
                req === null || req === void 0 ? void 0 : req.auth);
                const deletedIvrUuid = String((_b = listIvr === null || listIvr === void 0 ? void 0 : listIvr.uuid) !== null && _b !== void 0 ? _b : "").trim();
                if (deletedIvrUuid) {
                    yield DIDNumber_1.default.update({ forward_call_actions: null }, {
                        where: {
                            company_uuid,
                            forward_call_actions: { [sequelize_1.Op.ne]: "", [sequelize_1.Op.not]: null },
                            [sequelize_1.Op.or]: [
                                database_1.sequelize.where(database_1.sequelize.literal(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value')) ELSE NULL END`), deletedIvrUuid),
                                database_1.sequelize.where(database_1.sequelize.literal(`CASE WHEN JSON_VALID(forward_call_actions) THEN JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.value')) ELSE NULL END`), deletedIvrUuid),
                            ],
                        },
                    });
                }
