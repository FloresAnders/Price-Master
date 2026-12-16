import {
  collection,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type DocumentData,
  type FirestoreError,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from "firebase/firestore";

import { db } from "@/config/firebase";
import {
  assertCanManagePlanimetria,
  assertEmptyPlanimetriaParent,
  normalizePlanimetriaName,
  planimetriaNameIndexId,
  planimetriaNameKey,
  type PlanimetriaActor,
  type PlanimetriaCategory,
  type PlanimetriaProduct,
  type PlanimetriaZone,
} from "@/features/planimetria/model";

type SnapshotErrorHandler = (error: FirestoreError) => void;

const ZONES_COLLECTION = "planimetriaZones";
const ZONE_NAMES_COLLECTION = "planimetriaZoneNames";

const zoneCollection = () => collection(db, ZONES_COLLECTION);
const zoneRef = (zoneId: string) => doc(db, ZONES_COLLECTION, zoneId);
const zoneNameRef = (nameIndexId: string) =>
  doc(db, ZONE_NAMES_COLLECTION, nameIndexId);
const categoryCollection = (zoneId: string) =>
  collection(db, ZONES_COLLECTION, zoneId, "categories");
const categoryRef = (zoneId: string, categoryId: string) =>
  doc(db, ZONES_COLLECTION, zoneId, "categories", categoryId);
const categoryNameRef = (zoneId: string, nameIndexId: string) =>
  doc(
    db,
    ZONES_COLLECTION,
    zoneId,
    "categoryNames",
    nameIndexId,
  );
const productCollection = (zoneId: string, categoryId: string) =>
  collection(
    db,
    ZONES_COLLECTION,
    zoneId,
    "categories",
    categoryId,
    "products",
  );
const productRef = (zoneId: string, categoryId: string, productId: string) =>
  doc(
    db,
    ZONES_COLLECTION,
    zoneId,
    "categories",
    categoryId,
    "products",
    productId,
  );
const productNameRef = (
  zoneId: string,
  categoryId: string,
  nameIndexId: string,
) =>
  doc(
    db,
    ZONES_COLLECTION,
    zoneId,
    "categories",
    categoryId,
    "productNames",
    nameIndexId,
  );

function toZone(snapshot: QueryDocumentSnapshot<DocumentData>): PlanimetriaZone {
  return { id: snapshot.id, ...(snapshot.data() as Omit<PlanimetriaZone, "id">) };
}

function toCategory(
  snapshot: QueryDocumentSnapshot<DocumentData>,
): PlanimetriaCategory {
  return {
    id: snapshot.id,
    ...(snapshot.data() as Omit<PlanimetriaCategory, "id">),
  };
}

function toProduct(
  snapshot: QueryDocumentSnapshot<DocumentData>,
): PlanimetriaProduct {
  return {
    id: snapshot.id,
    ...(snapshot.data() as Omit<PlanimetriaProduct, "id">),
  };
}

function comparePlanimetriaOrder(
  left: PlanimetriaZone | PlanimetriaCategory | PlanimetriaProduct,
  right: PlanimetriaZone | PlanimetriaCategory | PlanimetriaProduct,
) {
  return (
    left.orden - right.orden ||
    left.orderTieBreaker.localeCompare(right.orderTieBreaker)
  );
}

function duplicateMessage(entity: "zona" | "categoría" | "producto") {
  return `Ya existe ${entity === "producto" ? "un" : "una"} ${entity} con ese nombre.`;
}

function staleMessage(entity: "zona" | "categoría" | "producto") {
  return `La ${entity} cambió en otra sesión. Actualice la vista e intente nuevamente.`;
}

function missingMessage(entity: "zona" | "categoría" | "producto") {
  return `${entity === "producto" ? "El" : "La"} ${entity} ya no existe.`;
}

function assertLiveEntity(
  exists: boolean,
  entity: "zona" | "categoría" | "producto",
): void {
  if (!exists) throw new Error(missingMessage(entity));
}

function assertFreshEntity(
  live: { nombreClave: string; nameIndexId: string },
  stale: { nombreClave: string; nameIndexId: string },
  entity: "zona" | "categoría" | "producto",
): void {
  if (
    live.nombreClave !== stale.nombreClave ||
    live.nameIndexId !== stale.nameIndexId
  ) {
    throw new Error(staleMessage(entity));
  }
}

function assertIndexOwner(
  indexData: DocumentData | undefined,
  entityId: string,
): void {
  if (indexData?.entityId !== entityId) {
    throw new Error(
      "El índice de nombre cambió. Actualice la vista e intente nuevamente.",
    );
  }
}

function indexPayload(entityId: string, nameKey: string, actorId: string) {
  return {
    entityId,
    nombreClave: nameKey,
    updatedAt: serverTimestamp(),
    updatedBy: actorId,
  };
}

function basePayload(input: {
  nombre: string;
  orden: number;
  orderTieBreaker: string;
  actorId: string;
}) {
  const nombre = normalizePlanimetriaName(input.nombre);
  const nombreClave = planimetriaNameKey(nombre);
  return {
    nombre,
    nombreClave,
    nameIndexId: planimetriaNameIndexId(nombreClave),
    orden: Number.isFinite(input.orden) ? input.orden : 1000,
    orderTieBreaker: input.orderTieBreaker,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: input.actorId,
    updatedBy: input.actorId,
  };
}

export function subscribePlanimetriaZones(
  onNext: (zones: PlanimetriaZone[]) => void,
  onError?: SnapshotErrorHandler,
): Unsubscribe {
  return onSnapshot(
    query(zoneCollection(), orderBy("orden", "asc")),
    (snapshot) =>
      onNext(snapshot.docs.map(toZone).sort(comparePlanimetriaOrder)),
    onError,
  );
}

export function subscribePlanimetriaCategories(
  zoneId: string,
  onNext: (categories: PlanimetriaCategory[]) => void,
  onError?: SnapshotErrorHandler,
): Unsubscribe {
  return onSnapshot(
    query(categoryCollection(zoneId), orderBy("orden", "asc")),
    (snapshot) =>
      onNext(snapshot.docs.map(toCategory).sort(comparePlanimetriaOrder)),
    onError,
  );
}

export function subscribePlanimetriaProducts(
  zoneId: string,
  categoryId: string,
  onNext: (products: PlanimetriaProduct[]) => void,
  onError?: SnapshotErrorHandler,
): Unsubscribe {
  return onSnapshot(
    query(productCollection(zoneId, categoryId), orderBy("orden", "asc")),
    (snapshot) =>
      onNext(snapshot.docs.map(toProduct).sort(comparePlanimetriaOrder)),
    onError,
  );
}

export async function createPlanimetriaZone(input: {
  nombre: string;
  orden?: number;
  actor: PlanimetriaActor;
}): Promise<string> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const newRef = doc(zoneCollection());
  const payload = basePayload({
    nombre: input.nombre,
    orden: input.orden ?? 1000,
    orderTieBreaker: newRef.id,
    actorId,
  });
  const nameRef = zoneNameRef(payload.nameIndexId);

  await runTransaction(db, async (transaction) => {
    if ((await transaction.get(nameRef)).exists()) {
      throw new Error(duplicateMessage("zona"));
    }
    transaction.set(newRef, { ...payload, categoryCount: 0 });
    transaction.set(
      nameRef,
      indexPayload(newRef.id, payload.nombreClave, actorId),
    );
  });
  return newRef.id;
}

export async function updatePlanimetriaZone(input: {
  zone: PlanimetriaZone;
  nombre: string;
  actor: PlanimetriaActor;
}): Promise<void> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const nombre = normalizePlanimetriaName(input.nombre);
  const nombreClave = planimetriaNameKey(nombre);
  const nameIndexId = planimetriaNameIndexId(nombreClave);
  const currentRef = zoneRef(input.zone.id);

  await runTransaction(db, async (transaction) => {
    const currentSnapshot = await transaction.get(currentRef);
    assertLiveEntity(currentSnapshot.exists(), "zona");
    const current = currentSnapshot.data() as PlanimetriaZone;
    assertFreshEntity(current, input.zone, "zona");
    const currentIndexRef = zoneNameRef(current.nameIndexId);
    const currentIndex = await transaction.get(currentIndexRef);
    assertIndexOwner(currentIndex.data(), input.zone.id);

    let nextIndexRef: ReturnType<typeof zoneNameRef> | null = null;
    if (nameIndexId !== current.nameIndexId) {
      nextIndexRef = zoneNameRef(nameIndexId);
      const nextIndex = await transaction.get(nextIndexRef);
      if (
        nextIndex.exists() &&
        nextIndex.data()?.entityId !== input.zone.id
      ) {
        throw new Error(duplicateMessage("zona"));
      }
    }

    if (nextIndexRef) {
      transaction.delete(currentIndexRef);
      transaction.set(
        nextIndexRef,
        indexPayload(input.zone.id, nombreClave, actorId),
      );
    }
    transaction.update(currentRef, {
      nombre,
      nombreClave,
      nameIndexId,
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
}

export async function deletePlanimetriaZone(input: {
  zone: PlanimetriaZone;
  actor: PlanimetriaActor;
}): Promise<void> {
  assertCanManagePlanimetria(input.actor);
  await runTransaction(db, async (transaction) => {
    const currentRef = zoneRef(input.zone.id);
    const currentSnapshot = await transaction.get(currentRef);
    assertLiveEntity(currentSnapshot.exists(), "zona");
    const current = currentSnapshot.data() as PlanimetriaZone;
    assertFreshEntity(current, input.zone, "zona");
    assertEmptyPlanimetriaParent(current.categoryCount, "zona");
    const currentIndexRef = zoneNameRef(current.nameIndexId);
    const currentIndex = await transaction.get(currentIndexRef);
    assertIndexOwner(currentIndex.data(), input.zone.id);
    transaction.delete(currentRef);
    transaction.delete(currentIndexRef);
  });
}

export async function createPlanimetriaCategory(input: {
  zoneId: string;
  nombre: string;
  orden?: number;
  actor: PlanimetriaActor;
}): Promise<string> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const parentRef = zoneRef(input.zoneId);
  const newRef = doc(categoryCollection(input.zoneId));
  const payload = basePayload({
    nombre: input.nombre,
    orden: input.orden ?? 1000,
    orderTieBreaker: newRef.id,
    actorId,
  });
  const nameRef = categoryNameRef(input.zoneId, payload.nameIndexId);

  await runTransaction(db, async (transaction) => {
    if (!(await transaction.get(parentRef)).exists()) {
      throw new Error("La zona seleccionada ya no existe.");
    }
    if ((await transaction.get(nameRef)).exists()) {
      throw new Error(duplicateMessage("categoría"));
    }
    transaction.set(newRef, {
      ...payload,
      zoneId: input.zoneId,
      productCount: 0,
    });
    transaction.set(
      nameRef,
      indexPayload(newRef.id, payload.nombreClave, actorId),
    );
    transaction.update(parentRef, {
      categoryCount: increment(1),
      categoryMutationId: newRef.id,
      categoryMutationType: "create",
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
  return newRef.id;
}

export async function updatePlanimetriaCategory(input: {
  category: PlanimetriaCategory;
  nombre: string;
  actor: PlanimetriaActor;
}): Promise<void> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const nombre = normalizePlanimetriaName(input.nombre);
  const nombreClave = planimetriaNameKey(nombre);
  const nameIndexId = planimetriaNameIndexId(nombreClave);
  const currentRef = categoryRef(input.category.zoneId, input.category.id);

  await runTransaction(db, async (transaction) => {
    const currentSnapshot = await transaction.get(currentRef);
    assertLiveEntity(currentSnapshot.exists(), "categoría");
    const current = currentSnapshot.data() as PlanimetriaCategory;
    assertFreshEntity(current, input.category, "categoría");
    const currentIndexRef = categoryNameRef(
      input.category.zoneId,
      current.nameIndexId,
    );
    const currentIndex = await transaction.get(currentIndexRef);
    assertIndexOwner(currentIndex.data(), input.category.id);

    let nextIndexRef: ReturnType<typeof categoryNameRef> | null = null;
    if (nameIndexId !== current.nameIndexId) {
      nextIndexRef = categoryNameRef(input.category.zoneId, nameIndexId);
      const nextIndex = await transaction.get(nextIndexRef);
      if (
        nextIndex.exists() &&
        nextIndex.data()?.entityId !== input.category.id
      ) {
        throw new Error(duplicateMessage("categoría"));
      }
    }

    if (nextIndexRef) {
      transaction.delete(currentIndexRef);
      transaction.set(
        nextIndexRef,
        indexPayload(input.category.id, nombreClave, actorId),
      );
    }
    transaction.update(currentRef, {
      nombre,
      nombreClave,
      nameIndexId,
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
}

export async function deletePlanimetriaCategory(input: {
  category: PlanimetriaCategory;
  actor: PlanimetriaActor;
}): Promise<void> {
  const actorId = assertCanManagePlanimetria(input.actor);
  await runTransaction(db, async (transaction) => {
    const currentRef = categoryRef(input.category.zoneId, input.category.id);
    const currentSnapshot = await transaction.get(currentRef);
    assertLiveEntity(currentSnapshot.exists(), "categoría");
    const current = currentSnapshot.data() as PlanimetriaCategory;
    assertFreshEntity(current, input.category, "categoría");
    assertEmptyPlanimetriaParent(current.productCount, "categoría");
    const currentIndexRef = categoryNameRef(
      input.category.zoneId,
      current.nameIndexId,
    );
    const currentIndex = await transaction.get(currentIndexRef);
    assertIndexOwner(currentIndex.data(), input.category.id);
    transaction.delete(currentRef);
    transaction.delete(currentIndexRef);
    transaction.update(zoneRef(input.category.zoneId), {
      categoryCount: increment(-1),
      categoryMutationId: input.category.id,
      categoryMutationType: "delete",
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
}

export async function createPlanimetriaProduct(input: {
  zoneId: string;
  categoryId: string;
  nombre: string;
  orden?: number;
  actor: PlanimetriaActor;
}): Promise<string> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const parentRef = categoryRef(input.zoneId, input.categoryId);
  const newRef = doc(productCollection(input.zoneId, input.categoryId));
  const payload = basePayload({
    nombre: input.nombre,
    orden: input.orden ?? 1000,
    orderTieBreaker: newRef.id,
    actorId,
  });
  const nameRef = productNameRef(
    input.zoneId,
    input.categoryId,
    payload.nameIndexId,
  );

  await runTransaction(db, async (transaction) => {
    if (!(await transaction.get(parentRef)).exists()) {
      throw new Error("La categoría seleccionada ya no existe.");
    }
    if ((await transaction.get(nameRef)).exists()) {
      throw new Error(duplicateMessage("producto"));
    }
    transaction.set(newRef, {
      ...payload,
      zoneId: input.zoneId,
      categoryId: input.categoryId,
    });
    transaction.set(
      nameRef,
      indexPayload(newRef.id, payload.nombreClave, actorId),
    );
    transaction.update(parentRef, {
      productCount: increment(1),
      productMutationId: newRef.id,
      productMutationType: "create",
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
  return newRef.id;
}

export async function updatePlanimetriaProduct(input: {
  product: PlanimetriaProduct;
  nombre: string;
  actor: PlanimetriaActor;
}): Promise<void> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const nombre = normalizePlanimetriaName(input.nombre);
  const nombreClave = planimetriaNameKey(nombre);
  const nameIndexId = planimetriaNameIndexId(nombreClave);
  const { zoneId, categoryId } = input.product;
  const currentRef = productRef(zoneId, categoryId, input.product.id);

  await runTransaction(db, async (transaction) => {
    const currentSnapshot = await transaction.get(currentRef);
    assertLiveEntity(currentSnapshot.exists(), "producto");
    const current = currentSnapshot.data() as PlanimetriaProduct;
    assertFreshEntity(current, input.product, "producto");
    const currentIndexRef = productNameRef(
      zoneId,
      categoryId,
      current.nameIndexId,
    );
    const currentIndex = await transaction.get(currentIndexRef);
    assertIndexOwner(currentIndex.data(), input.product.id);

    let nextIndexRef: ReturnType<typeof productNameRef> | null = null;
    if (nameIndexId !== current.nameIndexId) {
      nextIndexRef = productNameRef(zoneId, categoryId, nameIndexId);
      const nextIndex = await transaction.get(nextIndexRef);
      if (
        nextIndex.exists() &&
        nextIndex.data()?.entityId !== input.product.id
      ) {
        throw new Error(duplicateMessage("producto"));
      }
    }

    if (nextIndexRef) {
      transaction.delete(currentIndexRef);
      transaction.set(
        nextIndexRef,
        indexPayload(input.product.id, nombreClave, actorId),
      );
    }
    transaction.update(currentRef, {
      nombre,
      nombreClave,
      nameIndexId,
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
}

export async function deletePlanimetriaProduct(input: {
  product: PlanimetriaProduct;
  actor: PlanimetriaActor;
}): Promise<void> {
  const actorId = assertCanManagePlanimetria(input.actor);
  const { zoneId, categoryId } = input.product;
  await runTransaction(db, async (transaction) => {
    const currentRef = productRef(zoneId, categoryId, input.product.id);
    const currentSnapshot = await transaction.get(currentRef);
    assertLiveEntity(currentSnapshot.exists(), "producto");
    const current = currentSnapshot.data() as PlanimetriaProduct;
    assertFreshEntity(current, input.product, "producto");
    const currentIndexRef = productNameRef(
      zoneId,
      categoryId,
      current.nameIndexId,
    );
    const currentIndex = await transaction.get(currentIndexRef);
    assertIndexOwner(currentIndex.data(), input.product.id);
    transaction.delete(currentRef);
    transaction.delete(currentIndexRef);
    transaction.update(categoryRef(zoneId, categoryId), {
      productCount: increment(-1),
      productMutationId: input.product.id,
      productMutationType: "delete",
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
}

async function persistNeighborSwap(
  items: Array<{
    id: string;
    orden: number;
    orderTieBreaker: string;
    ref: ReturnType<typeof doc>;
  }>,
  itemId: string,
  direction: "up" | "down",
  actor: PlanimetriaActor,
): Promise<void> {
  const actorId = assertCanManagePlanimetria(actor);
  const currentIndex = items.findIndex((item) => item.id === itemId);
  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (
    currentIndex < 0 ||
    targetIndex < 0 ||
    targetIndex >= items.length
  ) {
    return;
  }

  const current = items[currentIndex];
  const target = items[targetIndex];
  const batch = writeBatch(db);
  [current, target].forEach((item) => {
    const other = item.id === current.id ? target : current;
    batch.update(item.ref, {
      orden: other.orden,
      orderTieBreaker: other.orderTieBreaker,
      updatedAt: serverTimestamp(),
      updatedBy: actorId,
    });
  });
  await batch.commit();
}

export function reorderPlanimetriaZones(input: {
  zones: PlanimetriaZone[];
  itemId: string;
  direction: "up" | "down";
  actor: PlanimetriaActor;
}): Promise<void> {
  return persistNeighborSwap(
    input.zones.map((zone) => ({
      id: zone.id,
      orden: zone.orden,
      orderTieBreaker: zone.orderTieBreaker,
      ref: zoneRef(zone.id),
    })),
    input.itemId,
    input.direction,
    input.actor,
  );
}

export function reorderPlanimetriaCategories(input: {
  categories: PlanimetriaCategory[];
  itemId: string;
  direction: "up" | "down";
  actor: PlanimetriaActor;
}): Promise<void> {
  return persistNeighborSwap(
    input.categories.map((category) => ({
      id: category.id,
      orden: category.orden,
      orderTieBreaker: category.orderTieBreaker,
      ref: categoryRef(category.zoneId, category.id),
    })),
    input.itemId,
    input.direction,
    input.actor,
  );
}

export function reorderPlanimetriaProducts(input: {
  products: PlanimetriaProduct[];
  itemId: string;
  direction: "up" | "down";
  actor: PlanimetriaActor;
}): Promise<void> {
  return persistNeighborSwap(
    input.products.map((product) => ({
      id: product.id,
      orden: product.orden,
      orderTieBreaker: product.orderTieBreaker,
      ref: productRef(product.zoneId, product.categoryId, product.id),
    })),
    input.itemId,
    input.direction,
    input.actor,
  );
}
