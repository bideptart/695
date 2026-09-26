import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client.js';
import { accounts } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { ALLOWED_MODELS, isAllowedModel } from '../services/groqClient.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

// Company-wide "Agentic AI" defaults shown on /admin-settings/knowledge/agentic-ai —
// distinct from any individual assistant's own persona/guardrails/guidelines.
settingsRouter.get('/', async (req, res, next) => {
  try {
    const account = await db.query.accounts.findFirst({ where: eq(accounts.id, req.accountId!) });
    if (!account) throw new HttpError(404, 'NOT_FOUND', 'Account not found');
    res.json({
      success: true,
      data: {
        isEnabled: account.isEnabled,
        defaultModelName: account.defaultModelName,
        defaultTemperature: account.defaultTemperature,
        availableModels: ALLOWED_MODELS,
      },
    });
  } catch (err) {
    next(err);
  }
});

const updateSettingsSchema = z.object({
  isEnabled: z.boolean(),
  defaultModelName: z.string().refine(isAllowedModel, { message: 'Unsupported model' }),
  defaultTemperature: z.number().min(0).max(2),
});

settingsRouter.put('/', async (req, res, next) => {
  try {
    const body = updateSettingsSchema.parse(req.body);
    const [updated] = await db
      .update(accounts)
      .set(body)
      .where(eq(accounts.id, req.accountId!))
      .returning();
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'Account not found');
    res.json({
      success: true,
      data: {
        isEnabled: updated.isEnabled,
        defaultModelName: updated.defaultModelName,
        defaultTemperature: updated.defaultTemperature,
        availableModels: ALLOWED_MODELS,
      },
    });
  } catch (err) {
    next(err);
  }
});
