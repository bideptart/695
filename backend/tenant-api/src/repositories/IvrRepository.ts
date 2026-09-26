
import getSequelizeInstance from "@/config/database";
import { IvrDeleteRequest, IvrListRequest, IvrRequest } from "@/interfaces/requests/IvrRequest";
import Ivr, { initIvrModel } from "@/models/IvrModel";
import { HttpException } from "@/exceptions/HttpException";
import { Op, QueryTypes } from "sequelize";
import { extensions } from "sequelize/types/utils/validator-extras";

export class IvrRepository {
    static upsertIvr = async (
        tenantDbName: string,
        tenantUserUuid: string,
        ivrData: IvrRequest,
    ): Promise<Ivr | string | null> => {
        const sequelizeInstance = getSequelizeInstance(tenantDbName);
        const transaction = await sequelizeInstance.transaction();

        // Initialize the Model with appropriate Sequelize Instance
        const Ivr = initIvrModel(sequelizeInstance);

        try {

            if (ivrData?.uuid) {
                const uuidExists = await Ivr.findOne({
                    where: {
                        uuid: ivrData?.uuid,
                    },
                });
                if (!uuidExists) {
                    throw new HttpException(422, `Invalid UUID`);
                }

                const upsertIvr = await uuidExists.update(
                    {
                        created_by: tenantUserUuid,
                        name: ivrData.name,
                        greetings: ivrData?.greetings,
                        settings: ivrData?.settings,
                        greeting_short: ivrData?.greeting_short,
                        invalid_sound: ivrData?.invalid_sound,
                        no_input_sound: ivrData?.no_input_sound,
                        max_failures: ivrData?.max_failures,
                        max_timeouts: ivrData?.max_timeouts,
                        timeout_limit: ivrData?.timeout_limit,
                        exec_on_max_failures: ivrData.exec_on_max_failures ?? null,
                        exec_on_max_timeouts: ivrData.exec_on_max_timeouts ?? null,
                        ivr_option: ivrData.ivr_option ?? null,
                        generic_keys: ivrData.generic_keys ?? null,
                        language: ivrData?.language,
                        site: ivrData?.site,
                        extension: ivrData?.extension,
                    },
                    { transaction },
                );

                // Commit the transaction
                await transaction.commit();

                return upsertIvr;
            } else {
                const extensionExist = await Ivr.findOne({ where: { extension: ivrData?.extension } });
                if (extensionExist) throw new HttpException(422, `This extension is already in use. Please choose a different one.`);
                const upsertIvr = await Ivr.create(
                    {
                        created_by: tenantUserUuid,
                        name: ivrData.name,
                        greetings: ivrData.greetings,
                        settings: ivrData.settings,
                        greeting_short: ivrData.greeting_short,
                        invalid_sound: ivrData.invalid_sound,
                        no_input_sound: ivrData.no_input_sound,
                        max_failures: ivrData.max_failures,
                        max_timeouts: ivrData.max_timeouts,
                        timeout_limit: ivrData.timeout_limit,
                        exec_on_max_failures: ivrData.exec_on_max_failures ?? null,
                        exec_on_max_timeouts: ivrData.exec_on_max_timeouts ?? null,
                        ivr_option: ivrData.ivr_option ?? null,
                        generic_keys: ivrData.generic_keys ?? null,
                        language: ivrData?.language,
                        site: ivrData?.site,
                        extension: ivrData?.extension,
                    },
                    { transaction },
                );

                // Commit the transaction
                await transaction.commit();

                return upsertIvr;
            }
        } catch (error) {
            // Rollback the transaction in case of any errors
            await transaction.rollback();
            throw new HttpException(422, `${error?.message}`);
        }
    };

    static ivrList = async (
        tenantDbName: string,
        ivrData: IvrListRequest,
    ): Promise<any | null> => {
        const page = ivrData.page || 1;
        const limit = ivrData.limit || 10;
        const sort = ivrData?.sort
            ? ivrData?.sort
            : { key: "created_at", desc: true };
        const sortBy = sort?.key || "created_at";
        const sortOrder = sort?.desc ? "DESC" : "ASC";
        const filter = ivrData?.filter || [];
        const where = {};

        const sequelizeInstance = getSequelizeInstance(tenantDbName);

        // Initialize the Model with appropriate Sequelize Instance
        const Ivr = initIvrModel(sequelizeInstance);

        if (filter.length) {
            filter.forEach(({ key, value }: { key: string, value: string }): void => {
                if (key === 'name') {
                    where[key] = { [Op.like]: `%${value}%` }
                } else {
                    where[key] = value
                }
            })
        }

        const { count, rows } = await Ivr.findAndCountAll({
            attributes: [
                "uuid",
                "created_by",
                "name",
                "greetings",
                "settings",
                "greeting_short",
                "invalid_sound",
                "no_input_sound",
                "max_failures",
                "max_timeouts",
                "timeout_limit",
                "exec_on_max_failures",
                "exec_on_max_timeouts",
                "ivr_option",
                "generic_keys",
                "language",
                "site",
                "extension",
                "did_number",
                "created_at",
            ],
            limit,
            offset: (page - 1) * limit,
            order: [[sortBy, sortOrder]],
            distinct: true,
            where: where,
        });

        // Post-process data from JSON string to object
        const processedIvr = await Promise.all(
            rows.map(async (ivr) => {
                return {
                    ...ivr.toJSON(),
                    exec_on_max_failures: ivr.exec_on_max_failures
                        ? JSON.parse(ivr.exec_on_max_failures)
                        : null,
                    exec_on_max_timeouts: ivr.exec_on_max_timeouts
                        ? JSON.parse(ivr.exec_on_max_timeouts)
                        : null
                };
            }),
        );

        const totalPages = Math.ceil(count / limit);

        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows: processedIvr,
        };
    };

    static ivrDelete = async (
        tenantDbName: string,
        ivrData: IvrDeleteRequest,
    ): Promise<any> => {
        const sequelizeInstance = getSequelizeInstance(tenantDbName);
        const transaction = await sequelizeInstance.transaction();

        // Initialize the Model with appropriate Sequelize Instance
        const Ivr = initIvrModel(sequelizeInstance);

        try {
            const deleteIvr = await Ivr.destroy({
                where: {
                    uuid: ivrData?.uuid,
                },
            });

            if (deleteIvr > 0) {
                await transaction.commit();
                return deleteIvr;
            } else {
                throw new HttpException(422, `No record found with the given UUID`);
            }
        } catch (error) {
            await transaction.rollback();
            throw new HttpException(422, `${error?.message}`);
        }
    };

    static ivrInfo = async (tenantDbName: string, uuid: string): Promise<any> => {
        if (!uuid) {
            throw new HttpException(422, `Please provide uuid!`);
        }
        const sequelizeInstance = getSequelizeInstance(tenantDbName);
        const Ivr = initIvrModel(sequelizeInstance);
        try {
            let response = await Ivr.findOne({ where: { uuid } });
            if (!response) {
                throw new HttpException(422, `Record does not exist!`);
            }
            return { response };
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    };

    static setDeleteMemberStatusIvr = async (tenantDbName: string, request: any): Promise<any> => {
        try {
            if (!request?.extension) { throw new HttpException(422, `Please provide extension!`); }

            const sequelizeInstance = getSequelizeInstance(tenantDbName);
            const extension = request?.extension;
            const newExtension = request?.logged_user_extension;
            const newName = request?.logged_user_name;
            const extensionValue = String(extension);
            const shouldUpdateValue = newExtension !== undefined && newExtension !== null;
            const shouldUpdateName = newName !== undefined && newName !== null;
            const newExtensionValue = shouldUpdateValue ? String(newExtension) : null;

            const parseJsonSafe = (value: any): { value: any; parsed: boolean } => {
                if (value === null || value === undefined || typeof value !== 'string') {
                    return { value, parsed: true };
                }
                try {
                    return { value: JSON.parse(value), parsed: true };
                } catch {
                    return { value, parsed: false };
                }
            };

            const isPlainObject = (value: any): boolean =>
                value !== null && typeof value === 'object' && !Array.isArray(value);

            const isMatch = (value: any): boolean => String(value) === extensionValue;

            const updateValueIfMatch = (obj: any, key: string): boolean => {
                if (!obj || !shouldUpdateValue || !isMatch(obj?.[key]) || String(obj?.[key]) === newExtensionValue) {
                    return false;
                }
                obj[key] = newExtension;
                return true;
            };

            const updateNameIfMatch = (obj: any, key: string): boolean => {
                if (!obj || !shouldUpdateName || obj?.[key] === newName) {
                    return false;
                }
                obj[key] = newName;
                return true;
            };

            const serializeForUpdate = (raw: any, parsed: boolean, value: any, changed: boolean): any => {
                if (!parsed) { return raw; }
                if (!changed && typeof raw === 'string') { return raw; }
                return JSON.stringify(value ?? null);
            };

            /** Find IVRs containing this extension */
            const ivrs: any = await sequelizeInstance.query(
                `
                SELECT uuid, settings, ivr_option, generic_keys
                FROM ivrs
                WHERE
                    JSON_SEARCH(settings, 'one', :extension) IS NOT NULL
                    OR JSON_SEARCH(ivr_option, 'one', :extension) IS NOT NULL
                    OR JSON_SEARCH(generic_keys, 'one', :extension) IS NOT NULL
                `,
                {
                    replacements: { extension },
                    type: QueryTypes.SELECT
                }
            );

            for (const ivr of ivrs) {
                const settingsRaw = ivr.settings;
                const ivrOptionRaw = ivr.ivr_option;
                const genericKeysRaw = ivr.generic_keys;

                const settingsParsed = parseJsonSafe(settingsRaw);
                const ivrOptionParsed = parseJsonSafe(ivrOptionRaw);
                const genericKeysParsed = parseJsonSafe(genericKeysRaw);

                const settings = isPlainObject(settingsParsed.value) ? settingsParsed.value : null;
                const ivrOption = Array.isArray(ivrOptionParsed.value) ? ivrOptionParsed.value : null;
                const genericKeys = isPlainObject(genericKeysParsed.value) ? genericKeysParsed.value : null;

                let settingsChanged = false;
                let ivrOptionChanged = false;
                let genericKeysChanged = false;

                /** ---------- SETTINGS ---------- */
                const operationalHours = settings?.operational_hours;
                if (operationalHours) {
                    const closedHourAction = operationalHours?.closed_hour_action;
                    if (closedHourAction && isMatch(closedHourAction?.value)) {
                        settingsChanged = updateValueIfMatch(closedHourAction, 'value') || settingsChanged;
                        settingsChanged = updateNameIfMatch(closedHourAction, 'value_label') || settingsChanged;
                    }

                    if (Array.isArray(operationalHours?.holidays)) {
                        for (const holiday of operationalHours.holidays) {
                            if (holiday && isMatch(holiday?.value)) {
                                settingsChanged = updateValueIfMatch(holiday, 'value') || settingsChanged;
                                settingsChanged = updateNameIfMatch(holiday, 'name') || settingsChanged;
                            }
                        }
                    }
                }

                /** ---------- IVR OPTION ---------- */
                if (Array.isArray(ivrOption)) {
                    for (const opt of ivrOption) {
                        if (opt && isMatch(opt?.value)) {
                            ivrOptionChanged = updateValueIfMatch(opt, 'value') || ivrOptionChanged;
                            ivrOptionChanged = updateNameIfMatch(opt, 'label') || ivrOptionChanged;
                        }
                    }
                }

                /** ---------- GENERIC KEYS ---------- */
                if (genericKeys) {
                    const timeoutAction = genericKeys?.timeout_action;
                    if (timeoutAction && isMatch(timeoutAction?.value)) {
                        genericKeysChanged = updateValueIfMatch(timeoutAction, 'value') || genericKeysChanged;
                        genericKeysChanged = updateNameIfMatch(timeoutAction, 'label') || genericKeysChanged;
                    }

                    const failureAction = genericKeys?.failure_action;
                    if (failureAction && isMatch(failureAction?.value)) {
                        genericKeysChanged = updateValueIfMatch(failureAction, 'value') || genericKeysChanged;
                        genericKeysChanged = updateNameIfMatch(failureAction, 'label') || genericKeysChanged;
                    }
                }

                /** ---------- UPDATE ---------- */
                if (settingsChanged || ivrOptionChanged || genericKeysChanged) {
                    await sequelizeInstance.query(
                        `
                        UPDATE ivrs
                        SET
                            settings = :settings,
                            ivr_option = :ivr_option,
                            generic_keys = :generic_keys
                        WHERE uuid = :uuid
                        `,
                        {
                            replacements: {
                                uuid: ivr.uuid,
                                settings: serializeForUpdate(settingsRaw, settingsParsed.parsed, settings, settingsChanged),
                                ivr_option: serializeForUpdate(ivrOptionRaw, ivrOptionParsed.parsed, ivrOption, ivrOptionChanged),
                                generic_keys: serializeForUpdate(genericKeysRaw, genericKeysParsed.parsed, genericKeys, genericKeysChanged)
                            },
                            type: QueryTypes.UPDATE
                        }
                    );
                }
            }

            return true;
        } catch (error: any) {
            throw new HttpException(422, `${error?.message}`);
        }
    };
}
