                // Call the tenant API using the service
                const tenantApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, `department/delete/${uuid}`, // Tenant API endpoint
                "DELETE", {}, req === null || req === void 0 ? void 0 : req.auth);
                yield database_1.sequelize.query(`
                    UPDATE did_numbers
                    SET forward_call_actions = NULL
                    WHERE deleted_at IS NULL
                      AND company_uuid = :companyUuid
                      AND forward_call_actions IS NOT NULL
                      AND JSON_VALID(forward_call_actions)
                      AND (
                        JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.call_handling.business_hours.value')) = :departmentUuid
                        OR JSON_UNQUOTE(JSON_EXTRACT(forward_call_actions, '$.forward_call_actions.call_handling.business_hours.value')) = :departmentUuid
                      )
                `, {
                    replacements: {
                        companyUuid: company_uuid,
                        departmentUuid: uuid,
                    },
                });
