import { sequelize } from "@/config/database";
import Company from "@/models/Company";

const CREDIT_SCALE = 10000;
const WALLET_SCALE = 1000;

const normalizeValue = (value: unknown, scale: number): number => {
    const parsedValue = Number(value);
    if (!Number.isFinite(parsedValue)) {
        return 0;
    }

    return Math.round((parsedValue + Number.EPSILON) * scale) / scale;
};

const normalizeCredits = (value: unknown): number => normalizeValue(value, CREDIT_SCALE);
const normalizeWallet = (value: unknown): number => normalizeValue(value, WALLET_SCALE);

export interface CompanyUsageCharge {
    totalCharge: number;
    creditsDeducted: number;
    walletDeducted: number;
    creditsRemaining: number;
    walletRemaining: number;
}

class CompanyUsageBillingError extends Error {
    public readonly statusCode: number;

    constructor(message: string, statusCode = 422) {
        super(message);
        this.name = "CompanyUsageBillingError";
        this.statusCode = statusCode;
    }
}

export default class CompanyUsageBillingHelper {
    public static normalizeCharge(value: unknown): number {
        return Math.max(normalizeCredits(value), 0);
    }

    public static async reserve(companyUuid: string, requestedCharge: number, serviceName: string, allowCredits = true): Promise<CompanyUsageCharge> {
        const totalCharge = this.normalizeCharge(requestedCharge);
        if (totalCharge <= 0) {
            throw new CompanyUsageBillingError(`A valid ${serviceName} rate is required.`);
        }

        return sequelize.transaction(async (transaction) => {
            const company = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "credits", "amount"],
                transaction,
                lock: transaction.LOCK.UPDATE,
            });

            if (!company) {
                throw new CompanyUsageBillingError("Company not found.", 404);
            }

            const credits = Math.max(normalizeCredits(company.credits), 0);
            const walletBalance = Math.max(normalizeWallet(company.amount), 0);
            const useCredits = allowCredits && credits >= totalCharge;
            const creditsDeducted = useCredits ? totalCharge : 0;
            const walletDeducted = useCredits ? 0 : normalizeWallet(totalCharge);

            if (walletDeducted > walletBalance) {
                throw new CompanyUsageBillingError(allowCredits ? `Insufficient credits and wallet balance for ${serviceName}.` : `Insufficient wallet balance for ${serviceName}.`);
            }

            const creditsRemaining = normalizeCredits(credits - creditsDeducted);
            const walletRemaining = normalizeWallet(walletBalance - walletDeducted);

            await company.update(
                {
                    credits: creditsRemaining,
                    amount: walletRemaining,
                },
                { transaction },
            );

            return {
                totalCharge,
                creditsDeducted,
                walletDeducted,
                creditsRemaining,
                walletRemaining,
            };
        });
    }

    public static async rollback(companyUuid: string, charge: Pick<CompanyUsageCharge, "creditsDeducted" | "walletDeducted">): Promise<void> {
        const creditsToRestore = this.normalizeCharge(charge.creditsDeducted);
        const walletToRestore = Math.max(normalizeWallet(charge.walletDeducted), 0);

        if (creditsToRestore === 0 && walletToRestore === 0) {
            return;
        }

        await sequelize.transaction(async (transaction) => {
            const company = await Company.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "credits", "amount"],
                transaction,
                lock: transaction.LOCK.UPDATE,
            });

            if (!company) {
                return;
            }

            await company.update(
                {
                    credits: normalizeCredits(Number(company.credits || 0) + creditsToRestore),
                    amount: normalizeWallet(Number(company.amount || 0) + walletToRestore),
                },
                { transaction },
            );
        });
    }
}
