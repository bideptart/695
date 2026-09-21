                /*MCM_C7_DELETE_KEEPS_ROUTING_V1*/
                /* forward_call_actions and settings are the NUMBER's routing
                   record -- hours, holidays, greeting, hold music, voicemail,
                   recording rules and the destination -- not the person's
                   ownership, and are never cleared here. removalRouting runs
                   FIRST, so the person's own numbers are inside the set it
                   mends instead of having been nulled before it looks. */
                const extension = findUser === null || findUser === void 0 ? void 0 : findUser.extension;
                if (extension) {
                    const numbers = yield database_1.sequelize.query(`
                        SELECT uuid, did_number, forward_call_actions
                        FROM did_numbers
                        WHERE company_uuid = :company_uuid
                            AND forward_call_actions IS NOT NULL
                            AND forward_call_actions LIKE :needle
                        `, {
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
                /* Ownership only. The routing each number kept then decides its
                   owner columns, the way models/DIDNumber.js derives them on
                   every write -- the bulk hook can only see this update's own
                   values, so on its own it would settle every one at "none". */
                const heldNumbers = yield database_1.sequelize.query(`
                    SELECT uuid, forward_call_actions
                    FROM did_numbers
                    WHERE company_uuid = :company_uuid AND user_uuid = :uuid
                    `, {
                    replacements: { company_uuid, uuid },
                    type: sequelize_1.QueryTypes.SELECT,
                    transaction,
                });
                yield DIDNumber_1.default.update({
                    user_uuid: null,
                    type: "P",
                }, {
                    where: {
                        user_uuid: uuid,
                        company_uuid,
                    },
                    transaction,
                });
                /* The derivation lives in models/DIDNumber.js. If that file is
                   ever rolled back to one without it, this must NOT throw
                   inside the transaction and stop every removal in every
                   company -- so the same rule is written out here as the
                   fallback. It is the model's, kept in step by hand. */
                const __mcmOwnerOf = typeof DIDNumber_1.__mcmOwnerFromRouting === "function"
                    ? DIDNumber_1.__mcmOwnerFromRouting
                    : (fca) => {
                        const byRoute = { EXTENSION: "person", DEPARTMENT: "group", QUEUE: "queue", IVR: "menu", AI: "ai", PHONE: "outside", VOICEMAIL: "voicemail" };
                        let parsed = null;
                        try {
                            parsed = typeof fca === "object" ? fca : (fca ? JSON.parse(String(fca)) : null);
                        }
                        catch (e) {
                            parsed = null;
                        }
                        const hours = parsed && parsed.call_handling ? parsed.call_handling.business_hours : null;
                        const type = String((hours && hours.type) || "").trim().toUpperCase();
                        if (type === "EXTENSION" && String((hours && hours.target) || "").trim().toLowerCase() === "room") {
                            return { owner_type: "room", owner_uuid: String((hours && hours.device_uuid) || "").trim() || null };
                        }
                        const owner_type = byRoute[type] || "none";
                        if (owner_type === "none")
                            return { owner_type, owner_uuid: null };
                        return { owner_type, owner_uuid: String((hours && hours.value) || "").trim() || null };
                    };
                for (const number of heldNumbers) {
                    const owner = __mcmOwnerOf(number.forward_call_actions, null);
                    yield DIDNumber_1.default.update(owner, {
                        where: { uuid: number.uuid, company_uuid },
                        transaction,
                        hooks: false,
                    });
                }
