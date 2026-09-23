                yield DIDNumber_1.default.update({
                    user_uuid: null,
                    type: "P",
                    forward_call_actions: null,
                    settings: null,
                }, {
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                });
                const extension = findUser === null || findUser === void 0 ? void 0 : findUser.extension;
                if (extension) {
                    /* Numbers that forwarded to this person: take out that one target
                       and keep the rest of the number's routing (hours, media,
                       recording, caller-id display) exactly as it was. Before, the
                       whole forward_call_actions and settings were nulled.
                       See helpers/removalRouting.ts for what each slot becomes. */
                    const numbers = yield database_1.sequelize.query(`
                        SELECT uuid, did_number, forward_call_actions
                        FROM did_numbers
                        WHERE company_uuid = :company_uuid
                            AND forward_call_actions IS NOT NULL
                            AND forward_call_actions LIKE :needle
                        `, {
                        /* A broad text match (the extension may be stored as a
                           number or a string); the helper decides precisely. */
                        replacements: { needle: `%${String(extension)}%`, company_uuid },
                        type: sequelize_1.QueryTypes.SELECT,
                        transaction,
                    });
                    for (const number of numbers) {
                        const result = (0, removalRouting_1.stripExtensionFromNumberRouting)(number.forward_call_actions, extension);
                        if (!result.changed)
                            continue;
                        yield DIDNumber_1.default.update({ forward_call_actions: JSON.stringify(result.value) }, { where: { uuid: number.uuid, company_uuid }, transaction });
                        routingCleared.push({ kind: "number", id: String((_a = number.did_number) !== null && _a !== void 0 ? _a : number.uuid), slots: result.cleared });
                    }
                    /* Colleagues whose personal forwarding pointed at this person:
                       take out that one target. "No answer" and "closed hours" fall
                       back to the colleague's OWN voicemail; nothing is ever
                       repointed at the person doing the removing. */
                    const users = yield database_1.sequelize.query(`
                        SELECT uuid, first_name, last_name, extension, call_forwarding
                        FROM users
                        WHERE company_uuid = :company_uuid
                            AND uuid <> :exclude_uuid
                            AND deleted_at IS NULL
                            AND CAST(call_forwarding AS CHAR) LIKE :needle
                        `, {
                        replacements: { needle: `%${String(extension)}%`, company_uuid, exclude_uuid: uuid },
                        type: sequelize_1.QueryTypes.SELECT,
                        transaction,
                    });
                    for (const user of users) {
                        const result = (0, removalRouting_1.stripExtensionFromPersonForwarding)(user.call_forwarding, extension, {
                            extension: user.extension,
                            first_name: user.first_name,
                            last_name: user.last_name,
                        });
                        if (!result.changed)
                            continue;
                        yield database_1.sequelize.query(`
                            UPDATE users
                            SET call_forwarding = :call_forwarding
                            WHERE uuid = :uuid AND company_uuid = :company_uuid
                            `, {
                            replacements: {
                                uuid: user.uuid,
                                company_uuid,
                                call_forwarding: JSON.stringify(result.value),
                            },
                            type: sequelize_1.QueryTypes.UPDATE,
                            transaction,
                        });
                        routingCleared.push({ kind: "person", id: String(user.uuid), slots: result.cleared });
                    }
                }
                if (routingCleared.length) {
                    console.log(`UserController.delete: removed ${uuid} (ext ${extension}) from routing:`, JSON.stringify(routingCleared));
                }