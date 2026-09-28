import { HttpException } from "@/exceptions/HttpException";
import CommonHelper from "@/helpers/CommonHelper";
import { SmsTemplateModel } from "@/models/SmsTemplateModel";
import { IUser } from "@/RequestWithUser";

/**
 * SMS templates. Kept in its own repository rather than added to SmsRepository,
 * which is already past a thousand lines and is where sending lives; a stored
 * sentence has nothing to do with delivery.
 */

const NAME_PATTERN = /^[A-Za-z0-9 _-]{1,64}$/;
const MAX_BODY = 1600; // ten segments; past this a carrier will split it anyway

/* {{name}} placeholders, in the order they first appear, without duplicates. */
const extractVariables = (body: string): string[] => {
    const found = String(body || "").match(/\{\{\s*[A-Za-z0-9_]+\s*\}\}/g) || [];
    const names = found.map((v) => v.replace(/[{}\s]/g, ""));
    return Array.from(new Set(names));
};

const clean = (value: unknown): string => String(value ?? "").trim();

export class SmsTemplateRepository {
    public static async list(requestData: any, userData: IUser): Promise<object> {
        const page = Math.max(1, Number(requestData?.page) || 1);
        const limit = Math.min(100, Math.max(1, Number(requestData?.limit || requestData?.length) || 10));
        const search = clean(requestData?.search);

        const filter: Record<string, unknown> = { company_uuid: userData?.companyUuid };
        if (search) {
            const safe = CommonHelper.escapeRegex(search);
            filter.$or = [
                { name: { $regex: safe, $options: "i" } },
                { body: { $regex: safe, $options: "i" } },
            ];
        }

        const [rows, total] = await Promise.all([
            SmsTemplateModel.find(filter)
                .sort({ updatedAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            SmsTemplateModel.countDocuments(filter),
        ]);

        return {
            rows,
            total,
            totalPages: Math.ceil(total / limit) || 1,
            currentPage: page,
            limit,
        };
    }

    public static async get(requestData: any, userData: IUser): Promise<object> {
        const id = clean(requestData?.id || requestData?._id);
        if (!id) throw new HttpException(422, "id is required");

        const template = await SmsTemplateModel.findOne({
            _id: id,
            company_uuid: userData?.companyUuid,
        }).lean();
        if (!template) throw new HttpException(404, "Template not found");
        return template;
    }

    public static async create(requestData: any, userData: IUser): Promise<object> {
        const name = clean(requestData?.name);
        const body = clean(requestData?.body);
        if (!NAME_PATTERN.test(name)) {
            throw new HttpException(422, "Name may use letters, numbers, spaces, hyphens and underscores, up to 64 characters");
        }
        if (!body) throw new HttpException(422, "The message cannot be empty");
        if (body.length > MAX_BODY) {
            throw new HttpException(422, `The message cannot be longer than ${MAX_BODY} characters`);
        }

        /* The unique index is what actually holds against two saves at once; this
           check exists only to give a readable message in the ordinary case. */
        const clash = await SmsTemplateModel.findOne({
            company_uuid: userData?.companyUuid,
            name,
        }).lean();
        if (clash) throw new HttpException(422, "A template with this name already exists");

        try {
            const created = await SmsTemplateModel.create({
                company_uuid: userData?.companyUuid,
                name,
                body,
                variables: extractVariables(body),
                created_by: userData?.userUuid || null,
                updated_by: userData?.userUuid || null,
            });
            return created.toObject ? created.toObject() : created;
        } catch (error: any) {
            if (error?.code === 11000) {
                throw new HttpException(422, "A template with this name already exists");
            }
            throw error;
        }
    }

    public static async update(requestData: any, userData: IUser): Promise<object> {
        const id = clean(requestData?.id || requestData?._id);
        if (!id) throw new HttpException(422, "id is required");

        const update: Record<string, unknown> = { updated_by: userData?.userUuid || null };

        if (requestData?.name !== undefined) {
            const name = clean(requestData.name);
            if (!NAME_PATTERN.test(name)) {
                throw new HttpException(422, "Name may use letters, numbers, spaces, hyphens and underscores, up to 64 characters");
            }
            update.name = name;
        }
        if (requestData?.body !== undefined) {
            const body = clean(requestData.body);
            if (!body) throw new HttpException(422, "The message cannot be empty");
            if (body.length > MAX_BODY) {
                throw new HttpException(422, `The message cannot be longer than ${MAX_BODY} characters`);
            }
            update.body = body;
            update.variables = extractVariables(body);
        }

        try {
            const saved = await SmsTemplateModel.findOneAndUpdate(
                { _id: id, company_uuid: userData?.companyUuid },
                { $set: update },
                { new: true },
            ).lean();
            if (!saved) throw new HttpException(404, "Template not found");
            return saved;
        } catch (error: any) {
            if (error?.code === 11000) {
                throw new HttpException(422, "A template with this name already exists");
            }
            throw error;
        }
    }

    public static async remove(requestData: any, userData: IUser): Promise<object> {
        const id = clean(requestData?.id || requestData?._id);
        if (!id) throw new HttpException(422, "id is required");

        const deleted = await SmsTemplateModel.findOneAndDelete({
            _id: id,
            company_uuid: userData?.companyUuid,
        }).lean();
        if (!deleted) throw new HttpException(404, "Template not found");
        return { deleted: true, id };
    }
}

export default SmsTemplateRepository;
