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
