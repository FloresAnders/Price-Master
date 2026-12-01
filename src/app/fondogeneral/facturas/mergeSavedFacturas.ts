import type { FacturaMovement } from "@/services/facturas";

export type FacturaQueryView = {
  company: string;
  startIso: string;
  endIso: string;
  filterEditedOnly: boolean;
  providerCode: string;
  paymentType: string;
  invoiceNumber: string;
  limit: number;
};

const matchesQuery = (item: FacturaMovement, view: FacturaQueryView): boolean => {
  if (item.empresa !== view.company || item.id.startsWith("fcr-pago-")) return false;
  if (view.filterEditedOnly) return true;
  return item.createdAt >= view.startIso &&
    item.createdAt < view.endIso &&
    (!view.providerCode || item.providerCode === view.providerCode) &&
    (!view.paymentType || item.paymentType === view.paymentType) &&
    (!view.invoiceNumber || item.invoiceNumber === view.invoiceNumber);
};

/** Apply documents already returned by a successful write without re-reading the entire query. */
export function mergeSavedFacturas(
  current: FacturaMovement[],
  saved: FacturaMovement[],
  view: FacturaQueryView,
): { movements: FacturaMovement[]; requiresReload: boolean } {
  const savedIds = new Set(saved.map((item) => item.id));
  const removedFromFullPage = current.length >= view.limit &&
    current.some((item) => savedIds.has(item.id) &&
      !saved.some((updated) => updated.id === item.id && matchesQuery(updated, view)));
  const merged = current.filter((item) => !savedIds.has(item.id));
  for (const item of saved) {
    if (matchesQuery(item, view)) merged.push(item);
  }
  merged.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  return {
    movements: merged.slice(0, view.limit),
    requiresReload: removedFromFullPage,
  };
}
