// Static registry of Refactor Arena modules for the app build. The Node loader (`lib/refactor/load.ts`) imports
// `meta.ts` by path, which a bundler cannot follow, so the app lists the modules here explicitly.
import type { RefactorMeta } from "@/lib/refactor/types";
import { meta as paymentSwitch } from "./payment-switch/meta";

export const REFACTOR_REGISTRY: Record<string, RefactorMeta> = {
  [paymentSwitch.id]: paymentSwitch,
};
