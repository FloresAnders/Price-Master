export type PlanimetriaRole = "user" | "admin" | "superadmin";

export type PlanimetriaActor = {
  id?: string;
  role?: PlanimetriaRole;
  ownerId?: string;
  eliminate?: boolean;
};

export const DEFAULT_PLANIMETRIA_ZONE_COLOR = "#0891B2";
export const MAX_PLANIMETRIA_BULK_PRODUCTS = 100;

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
  color: string;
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

export function resolvePlanimetriaAdminId(
  actor: PlanimetriaActor,
  selectedAdminId?: string,
): string {
  if (actor.role === "superadmin") {
    const selected = selectedAdminId?.trim();
    if (!selected) {
      throw new Error("Seleccione un admin principal para ver su Planimetría.");
    }
    return selected;
  }

  if (actor.role === "admin" && actor.eliminate !== true) {
    const actorId = actor.id?.trim();
    if (actorId) return actorId;
  }

  if (actor.role === "admin" || actor.role === "user") {
    const ownerId = actor.ownerId?.trim();
    if (ownerId) return ownerId;
  }

  throw new Error("No se pudo determinar el admin principal de Planimetría.");
}

export function normalizePlanimetriaColor(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (!/^#[0-9A-F]{6}$/u.test(normalized)) {
    throw new Error("Seleccione un color válido para la zona.");
  }
  return normalized;
}

function colorLuminance(color: string): number {
  const normalized = normalizePlanimetriaColor(color);
  const channels = [1, 3, 5].map((offset) => {
    const component =
      Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return component <= 0.04045
      ? component / 12.92
      : ((component + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function getPlanimetriaContrastText(
  color: string,
): "#0F172A" | "#FFFFFF" {
  const background = colorLuminance(color);
  const dark = colorLuminance("#0F172A");
  const white = 1;
  const darkContrast = (background + 0.05) / (dark + 0.05);
  const whiteContrast = (white + 0.05) / (background + 0.05);
  return darkContrast >= whiteContrast ? "#0F172A" : "#FFFFFF";
}

export function parsePlanimetriaProductNames(
  text: string,
  maxItems = MAX_PLANIMETRIA_BULK_PRODUCTS,
): { names: string[]; duplicateCount: number; blankCount: number } {
  const lines = text.split(/\r\n|\n|\r/gu);
  const nonEmptyLines = lines.filter((line) => line.trim().length > 0);
  if (nonEmptyLines.length > maxItems) {
    throw new Error(
      `Puede agregar un máximo de ${maxItems} productos por carga.`,
    );
  }

  const names: string[] = [];
  const seen = new Set<string>();
  let duplicateCount = 0;
  let blankCount = 0;

  lines.forEach((line) => {
    if (!line.trim()) {
      blankCount += 1;
      return;
    }
    const nombre = normalizePlanimetriaName(line);
    const key = planimetriaNameKey(nombre);
    if (seen.has(key)) {
      duplicateCount += 1;
      return;
    }
    seen.add(key);
    names.push(nombre);
  });

  return { names, duplicateCount, blankCount };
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
