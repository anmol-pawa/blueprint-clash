// Static registry of Refactor Arena modules for the app build. The Node loader (`lib/refactor/load.ts`) imports
// `meta.ts` by path, which a bundler cannot follow, so the app lists the modules here explicitly.
import type { RefactorMeta } from "@/lib/refactor/types";
import { meta as articleWorkflow } from "./article-workflow/meta";
import { meta as canvasOwnership } from "./canvas-ownership/meta";
import { meta as exportVisitor } from "./export-visitor/meta";
import { meta as configSingleton } from "./config-singleton/meta";
import { meta as notifierExplosion } from "./notifier-explosion/meta";
import { meta as orderGodClass } from "./order-god-class/meta";
import { meta as paymentSwitch } from "./payment-switch/meta";
import { meta as rentalDesk } from "./rental-desk/meta";
import { meta as reportTemplate } from "./report-template/meta";
import { meta as shippingQuote } from "./shipping-quote/meta";
import { meta as stockAlerts } from "./stock-alerts/meta";
import { meta as walletTransfer } from "./wallet-transfer/meta";

export const REFACTOR_REGISTRY: Record<string, RefactorMeta> = {
  [paymentSwitch.id]: paymentSwitch,
  [orderGodClass.id]: orderGodClass,
  [reportTemplate.id]: reportTemplate,
  [configSingleton.id]: configSingleton,
  [notifierExplosion.id]: notifierExplosion,
  [canvasOwnership.id]: canvasOwnership,
  [exportVisitor.id]: exportVisitor,
  [articleWorkflow.id]: articleWorkflow,
  [shippingQuote.id]: shippingQuote,
  [walletTransfer.id]: walletTransfer,
  [rentalDesk.id]: rentalDesk,
  [stockAlerts.id]: stockAlerts,
};
