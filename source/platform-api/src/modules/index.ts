// The module register. A new lane adds its module here and nowhere else.
// See README, "Adding a module".

import type { ModuleDef } from '../core/registry';
import { approvalsModule } from './approvals';
import { auditModule } from './audit';
import { authModule } from './auth';
import { companyModule } from './company';
import { costModule, marginModule } from './cost';
import { creditsModule } from './credits';
import { dunningModule } from './dunning';
import { healthModule } from './health';
import { identityModule } from './identity';
import { impersonationModule } from './impersonation';
import { invoicesModule } from './invoices';
import { paymentsModule } from './payments';
import { planLegacyModule, plansModule } from './plans';
import { priceBookModule } from './pricebook';
import { rateCardsModule, rateLegacyModule } from './ratecards';
import { revenueModule } from './revenue';
import { securityModule } from './security';
import { subscriptionsModule } from './subscriptions';
import { walletModule } from './wallet';
import { rollupsModule } from './rollups';
import { rollupRunModule } from './rollups/run';
import { reportsModule } from './reports';
import { carrierQualityModule } from './carrierquality';
import { supportModule } from './support';
import { fraudModule } from './fraud';
import { complianceModule } from './compliance';
import { provisioningModule } from './provisioning';

export const MODULES: readonly ModuleDef[] = [
  healthModule,
  authModule,
  identityModule,
  auditModule,
  approvalsModule,
  impersonationModule,
  companyModule,
  securityModule,
  rateCardsModule,
  priceBookModule,
  costModule,
  marginModule,
  plansModule,
  subscriptionsModule,
  rateLegacyModule,
  planLegacyModule,
  invoicesModule,
  paymentsModule,
  dunningModule,
  creditsModule,
  walletModule,
  revenueModule,
  rollupsModule,
  rollupRunModule,
  reportsModule,
  carrierQualityModule,
  supportModule,
  fraudModule,
  complianceModule,
  provisioningModule,
];
