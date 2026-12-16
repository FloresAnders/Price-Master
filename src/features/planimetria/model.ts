export type PlanimetriaRole = "user" | "admin" | "superadmin";

export type PlanimetriaActor = {
  id?: string;
  role?: PlanimetriaRole;
};

export type PlanimetriaDirection = "up" | "down";

export interface PlanimetriaOrderedItem {
  id: string;
  orden: number;
}

export interface PlanimetriaBaseItem extends PlanimetriaOrderedItem {
  nombre: string;
  nombreClave: string;
  nameIndexId: string;
  orderTieBreaker: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdBy?: string;
  updatedBy?: string;
}

export interface PlanimetriaZone extends PlanimetriaBaseItem {
  categoryCount: number;
  categoryMutationId?: string;
  categoryMutationType?: "create" | "delete";
}

export interface PlanimetriaCategory extends PlanimetriaBaseItem {
  zoneId: string;
  productCount: number;
  productMutationId?: string;
  productMutationType?: "create" | "delete";
}

export interface PlanimetriaProduct extends PlanimetriaBaseItem {
  zoneId: string;
  categoryId: string;
}

export function normalizePlanimetriaName(value: string): string {
  const normalized = value.trim().replace(/\s+/gu, " ");
  if (!normalized) throw new Error("El nombre es obligatorio.");
  if (normalized.length > 120) {
    throw new Error("El nombre no puede superar 120 caracteres.");
  }
  return normalized;
}

export function planimetriaNameKey(value: string): string {
  return normalizePlanimetriaName(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLocaleLowerCase("es-CR")
    .replaceAll("/", "／");
}

export function planimetriaNameIndexId(nameKey: string): string {
  return `n:${nameKey}`;
}

export function planimetriaSearchKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/gu, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLocaleLowerCase("es-CR")
    .replaceAll("/", "／");
}

export function canManagePlanimetria(role?: PlanimetriaRole): boolean {
  return role === "admin" || role === "superadmin";
}

export function assertCanManagePlanimetria(actor: PlanimetriaActor): string {
  if (!canManagePlanimetria(actor.role)) {
    throw new Error("No tiene permisos para modificar Planimetría.");
  }
  const actorId = actor.id?.trim();
  if (!actorId) throw new Error("No se pudo identificar al usuario.");
  return actorId;
}

export function movePlanimetriaItem<T extends PlanimetriaOrderedItem>(
  items: readonly T[],
  itemId: string,
  direction: PlanimetriaDirection,
): T[] {
  const currentIndex = items.findIndex((item) => item.id === itemId);
  if (currentIndex < 0) return [...items];
  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return [...items];

  const moved = [...items];
  [moved[currentIndex], moved[targetIndex]] = [
    moved[targetIndex],
    moved[currentIndex],
  ];
  return moved;
}

export function assertEmptyPlanimetriaParent(
  childCount: number,
  entity: "zona" | "categoría",
): void {
  if (childCount <= 0) return;
  const childLabel = entity === "zona" ? "categorías" : "productos";
  throw new Error(
    `No se puede eliminar la ${entity} mientras tenga ${childLabel}.`,
  );
}
