"use client";

import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Folder,
  LayoutGrid,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { useAuth } from "@/hooks/useAuth";
import useToast from "@/hooks/useToast";
import { normalizeUserPermissions } from "@/utils/permissions";
import {
  DEFAULT_PLANIMETRIA_ZONE_COLOR,
  assertEmptyPlanimetriaParent,
  canManagePlanimetria,
  getPlanimetriaContrastText,
  planimetriaSearchKey,
  resolvePlanimetriaAdminId,
  type PlanimetriaActor,
  type PlanimetriaCategory,
  type PlanimetriaDirection,
  type PlanimetriaProduct,
  type PlanimetriaZone,
} from "@/features/planimetria/model";
import {
  createPlanimetriaCategory,
  createPlanimetriaProduct,
  createPlanimetriaProducts,
  createPlanimetriaZone,
  deletePlanimetriaCategory,
  deletePlanimetriaProduct,
  deletePlanimetriaZone,
  reorderPlanimetriaCategories,
  reorderPlanimetriaProducts,
  reorderPlanimetriaZones,
  subscribePlanimetriaCategories,
  subscribePlanimetriaProducts,
  subscribePlanimetriaZones,
  updatePlanimetriaCategory,
  updatePlanimetriaProduct,
  updatePlanimetriaZone,
} from "@/services/planimetria";
import { UsersService } from "@/services/users";
import type { User } from "@/types/firestore";
import {
  DeleteDialog,
  EntityDialog,
} from "@/features/planimetria/EntityDialog";
import styles from "./Planimetria.module.css";

type Level = "zones" | "categories" | "products";
type EntityKind = "zone" | "category" | "product";
type PlanimetriaEntity =
  PlanimetriaZone | PlanimetriaCategory | PlanimetriaProduct;

type EntityTarget = {
  kind: EntityKind;
  mode: "create" | "edit";
  item?: PlanimetriaEntity;
};

type DeleteTarget = {
  kind: EntityKind;
  item: PlanimetriaEntity;
};

const entityLabels: Record<EntityKind, "zona" | "categoría" | "producto"> = {
  zone: "zona",
  category: "categoría",
  product: "producto",
};

function nextOrder(items: Array<{ orden: number }>) {
  return (items.at(-1)?.orden ?? 0) + 1000;
}

function messageFromError(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function ManagementActions({
  name,
  first,
  last,
  busy,
  reorderDisabled,
  onMove,
  onEdit,
  onDelete,
}: {
  name: string;
  first: boolean;
  last: boolean;
  busy: boolean;
  reorderDisabled: boolean;
  onMove: (direction: PlanimetriaDirection) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const buttonClass =
    "inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-700 text-slate-300 transition hover:border-cyan-400/60 hover:bg-slate-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 disabled:cursor-not-allowed disabled:opacity-35";

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
      <button
        type="button"
        onClick={() => onMove("up")}
        disabled={first || busy || reorderDisabled}
        aria-label={`Subir ${name}`}
        className={buttonClass}
      >
        <ChevronUp aria-hidden="true" className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onMove("down")}
        disabled={last || busy || reorderDisabled}
        aria-label={`Bajar ${name}`}
        className={buttonClass}
      >
        <ChevronDown aria-hidden="true" className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onEdit}
        disabled={busy}
        aria-label={`Editar ${name}`}
        className={buttonClass}
      >
        <Pencil aria-hidden="true" className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={busy}
        aria-label={`Eliminar ${name}`}
        className={`${buttonClass} hover:border-rose-400/60 hover:text-rose-200`}
      >
        <Trash2 aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}

export default function PlanimetriaClient() {
  const { user, firebaseAuthReady } = useAuth();
  const { showToast } = useToast();
  const [level, setLevel] = useState<Level>("zones");
  const [zones, setZones] = useState<PlanimetriaZone[]>([]);
  const [categories, setCategories] = useState<PlanimetriaCategory[]>([]);
  const [products, setProducts] = useState<PlanimetriaProduct[]>([]);
  const [selectedZone, setSelectedZone] = useState<PlanimetriaZone | null>(
    null,
  );
  const [selectedCategory, setSelectedCategory] =
    useState<PlanimetriaCategory | null>(null);
  const [loadingByLevel, setLoadingByLevel] = useState<Record<Level, boolean>>({
    zones: true,
    categories: false,
    products: false,
  });
  const [loadErrors, setLoadErrors] = useState<Partial<Record<Level, string>>>(
    {},
  );
  const [loadedCategoriesFor, setLoadedCategoriesFor] = useState("");
  const [retryVersion, setRetryVersion] = useState(0);
  const [authError, setAuthError] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [entityTarget, setEntityTarget] = useState<EntityTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState("");
  const [principalAdmins, setPrincipalAdmins] = useState<User[]>([]);
  const [selectedAdminId, setSelectedAdminId] = useState("");
  const [adminDirectoryError, setAdminDirectoryError] = useState("");
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const selectedZoneId = selectedZone?.id ?? "";
  const selectedCategoryId = selectedCategory?.id ?? "";
  const loading = loadingByLevel[level];
  const activeLoadError = loadErrors[level] ?? "";

  const canManage = canManagePlanimetria(user?.role);
  const isSuperAdmin = user?.role === "superadmin";
  const hasAccess = useMemo(
    () =>
      normalizeUserPermissions(user?.permissions, user?.role || "user")
        .planimetria,
    [user?.permissions, user?.role],
  );
  const actor: PlanimetriaActor = useMemo(
    () => ({
      id: user?.id,
      role: user?.role,
      ownerId: user?.ownerId,
      eliminate: user?.eliminate,
    }),
    [user?.eliminate, user?.id, user?.ownerId, user?.role],
  );
  const catalogAdminId = useMemo(() => {
    try {
      return resolvePlanimetriaAdminId(actor, selectedAdminId);
    } catch {
      return "";
    }
  }, [actor, selectedAdminId]);
  const canCreate =
    hasAccess &&
    canManage &&
    firebaseAuthReady &&
    Boolean(catalogAdminId) &&
    !loading &&
    !activeLoadError &&
    !authError &&
    !adminDirectoryError;

  useEffect(() => {
    if (!hasAccess || !isSuperAdmin || !user) {
      setPrincipalAdmins([]);
      setSelectedAdminId("");
      setAdminDirectoryError("");
      setLoadingAdmins(false);
      return;
    }

    let active = true;
    setLoadingAdmins(true);
    setAdminDirectoryError("");
    void UsersService.findUsersByRole(user, "admin")
      .then((admins) => {
        if (!active) return;
        const principals = admins
          .filter(
            (admin) =>
              admin.role === "admin" &&
              admin.eliminate !== true &&
              admin.isActive !== false &&
              Boolean(admin.id),
          )
          .sort((left, right) => left.name.localeCompare(right.name, "es"));
        setPrincipalAdmins(principals);
        setSelectedAdminId((current) =>
          principals.some((admin) => admin.id === current)
            ? current
            : principals[0]?.id || "",
        );
        if (principals.length === 0) {
          setAdminDirectoryError(
            "No hay admins principales activos disponibles.",
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setPrincipalAdmins([]);
        setSelectedAdminId("");
        setAdminDirectoryError("No se pudieron cargar los admins principales.");
      })
      .finally(() => {
        if (active) setLoadingAdmins(false);
      });

    return () => {
      active = false;
    };
  }, [hasAccess, isSuperAdmin, user]);

  useEffect(() => {
    setLevel("zones");
    setZones([]);
    setCategories([]);
    setProducts([]);
    setSelectedZone(null);
    setSelectedCategory(null);
    setLoadedCategoriesFor("");
    setSearch("");
    setError("");
    setDialogError("");
    setOrderStatus("");
    setLoadErrors({});
    setEntityTarget(null);
    setDeleteTarget(null);
    setLoadingByLevel({
      zones: Boolean(catalogAdminId),
      categories: false,
      products: false,
    });
  }, [catalogAdminId]);

  useEffect(() => {
    if (!hasAccess) return;
    if (firebaseAuthReady) {
      setAuthError("");
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setAuthError(
        "No se pudo autorizar la conexión con Planimetría. Intente nuevamente.",
      );
      setLoadingByLevel((current) => ({ ...current, zones: false }));
    }, 10_000);
    return () => window.clearTimeout(timeoutId);
  }, [firebaseAuthReady, hasAccess]);

  useEffect(() => {
    if (!hasAccess || !firebaseAuthReady || !catalogAdminId) return;
    setLoadingByLevel((current) => ({ ...current, zones: true }));
    setLoadErrors((current) => ({ ...current, zones: "" }));
    return subscribePlanimetriaZones(
      catalogAdminId,
      (nextZones) => {
        setZones(nextZones);
        setSelectedZone((current) =>
          current
            ? (nextZones.find((zone) => zone.id === current.id) ?? current)
            : null,
        );
        setLoadingByLevel((current) => ({ ...current, zones: false }));
        setLoadErrors((current) => ({ ...current, zones: "" }));
      },
      () => {
        setLoadErrors((current) => ({
          ...current,
          zones: "No se pudieron cargar las zonas. Intente nuevamente.",
        }));
        setLoadingByLevel((current) => ({ ...current, zones: false }));
      },
    );
  }, [catalogAdminId, firebaseAuthReady, hasAccess, retryVersion]);

  useEffect(() => {
    if (
      !hasAccess ||
      !firebaseAuthReady ||
      !catalogAdminId ||
      level === "zones" ||
      !selectedZoneId
    ) {
      return;
    }
    setLoadingByLevel((current) => ({ ...current, categories: true }));
    setLoadErrors((current) => ({ ...current, categories: "" }));
    return subscribePlanimetriaCategories(
      catalogAdminId,
      selectedZoneId,
      (nextCategories) => {
        setCategories(nextCategories);
        setLoadedCategoriesFor(selectedZoneId);
        setSelectedCategory((current) =>
          current
            ? (nextCategories.find((category) => category.id === current.id) ??
              current)
            : null,
        );
        setLoadingByLevel((current) => ({ ...current, categories: false }));
        setLoadErrors((current) => ({ ...current, categories: "" }));
      },
      () => {
        setLoadErrors((current) => ({
          ...current,
          categories:
            "No se pudieron cargar las categorías. Intente nuevamente.",
        }));
        setLoadingByLevel((current) => ({ ...current, categories: false }));
      },
    );
  }, [
    catalogAdminId,
    firebaseAuthReady,
    hasAccess,
    level,
    retryVersion,
    selectedZoneId,
  ]);

  useEffect(() => {
    if (
      !firebaseAuthReady ||
      !hasAccess ||
      !catalogAdminId ||
      level !== "products" ||
      !selectedZoneId ||
      !selectedCategoryId
    ) {
      return;
    }
    setLoadingByLevel((current) => ({ ...current, products: true }));
    setLoadErrors((current) => ({ ...current, products: "" }));
    return subscribePlanimetriaProducts(
      catalogAdminId,
      selectedZoneId,
      selectedCategoryId,
      (nextProducts) => {
        setProducts(nextProducts);
        setLoadingByLevel((current) => ({ ...current, products: false }));
        setLoadErrors((current) => ({ ...current, products: "" }));
      },
      () => {
        setLoadErrors((current) => ({
          ...current,
          products: "No se pudieron cargar los productos. Intente nuevamente.",
        }));
        setLoadingByLevel((current) => ({ ...current, products: false }));
      },
    );
  }, [
    firebaseAuthReady,
    hasAccess,
    catalogAdminId,
    level,
    retryVersion,
    selectedCategoryId,
    selectedZoneId,
  ]);

  useEffect(() => {
    if (
      level === "zones" ||
      !selectedZoneId ||
      loadingByLevel.zones ||
      zones.some((zone) => zone.id === selectedZoneId)
    ) {
      return;
    }
    setLevel("zones");
    setSelectedZone(null);
    setSelectedCategory(null);
    setCategories([]);
    setProducts([]);
    setEntityTarget(null);
    setDeleteTarget(null);
    setError("La zona seleccionada fue eliminada en otra sesión.");
  }, [level, loadingByLevel.zones, selectedZoneId, zones]);

  useEffect(() => {
    if (
      level !== "products" ||
      !selectedZoneId ||
      !selectedCategoryId ||
      loadedCategoriesFor !== selectedZoneId ||
      loadingByLevel.categories ||
      categories.some((category) => category.id === selectedCategoryId)
    ) {
      return;
    }
    setLevel("categories");
    setSelectedCategory(null);
    setProducts([]);
    setEntityTarget(null);
    setDeleteTarget(null);
    setError("La categoría seleccionada fue eliminada en otra sesión.");
  }, [
    categories,
    level,
    loadedCategoriesFor,
    loadingByLevel.categories,
    selectedCategoryId,
    selectedZoneId,
  ]);

  if (!hasAccess) {
    return (
      <section className="mx-auto w-full max-w-2xl px-4 py-16 text-center sm:px-6">
        <h1 className="text-3xl font-bold text-white">Acceso no autorizado</h1>
        <p className="mt-3 text-slate-400">
          Su usuario no tiene habilitado el permiso de Planimetría.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-700 px-4 font-semibold text-slate-200 hover:border-cyan-400/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
        >
          Volver al inicio
        </Link>
      </section>
    );
  }

  const currentItems =
    level === "zones" ? zones : level === "categories" ? categories : products;
  const searchKey = planimetriaSearchKey(search);
  const filteredItems = currentItems.filter(
    (item) => !searchKey || item.nombreClave.includes(searchKey),
  );

  const title =
    level === "zones"
      ? "Planimetría"
      : level === "categories"
        ? selectedZone?.nombre || "Categorías"
        : selectedCategory?.nombre || "Productos";
  const description =
    level === "zones"
      ? "Consulta y gestión de zonas, categorías y productos mínimos."
      : level === "categories"
        ? "Categorías mínimas definidas para esta zona."
        : "Productos que forman el surtido mínimo de esta categoría.";

  const goToZones = () => {
    setLevel("zones");
    setSelectedZone(null);
    setSelectedCategory(null);
    setCategories([]);
    setProducts([]);
    setSearch("");
    setError("");
  };

  const goToCategories = (zone = selectedZone) => {
    if (!zone) return;
    setSelectedZone(zone);
    setSelectedCategory(null);
    setCategories([]);
    setLoadedCategoriesFor("");
    setProducts([]);
    setLoadingByLevel((current) => ({ ...current, categories: true }));
    setLevel("categories");
    setSearch("");
    setError("");
  };

  const goToProducts = (category: PlanimetriaCategory) => {
    setSelectedCategory(category);
    setProducts([]);
    setLoadingByLevel((current) => ({ ...current, products: true }));
    setLevel("products");
    setSearch("");
    setError("");
  };

  const openCreate = () => {
    if (!canCreate) return;
    const kind: EntityKind =
      level === "zones"
        ? "zone"
        : level === "categories"
          ? "category"
          : "product";
    setDialogError("");
    setEntityTarget({ kind, mode: "create" });
  };

  const retryLoad = () => {
    if (authError) {
      window.location.reload();
      return;
    }
    setLoadingByLevel((current) => ({ ...current, [level]: true }));
    setLoadErrors((current) => ({ ...current, [level]: "" }));
    setRetryVersion((current) => current + 1);
  };

  const openEdit = (kind: EntityKind, item: PlanimetriaEntity) => {
    setDialogError("");
    setEntityTarget({ kind, mode: "edit", item });
  };

  const saveEntity = async (name: string, color?: string) => {
    if (!entityTarget || !catalogAdminId) return;
    setSaving(true);
    setDialogError("");
    try {
      if (entityTarget.kind === "zone") {
        if (entityTarget.mode === "create") {
          await createPlanimetriaZone({
            adminId: catalogAdminId,
            nombre: name,
            color: color || DEFAULT_PLANIMETRIA_ZONE_COLOR,
            orden: nextOrder(zones),
            actor,
          });
        } else {
          await updatePlanimetriaZone({
            adminId: catalogAdminId,
            zone: entityTarget.item as PlanimetriaZone,
            nombre: name,
            color: color || (entityTarget.item as PlanimetriaZone).color,
            actor,
          });
        }
      } else if (entityTarget.kind === "category" && selectedZone) {
        if (entityTarget.mode === "create") {
          await createPlanimetriaCategory({
            adminId: catalogAdminId,
            zoneId: selectedZone.id,
            nombre: name,
            orden: nextOrder(categories),
            actor,
          });
        } else {
          await updatePlanimetriaCategory({
            adminId: catalogAdminId,
            category: entityTarget.item as PlanimetriaCategory,
            nombre: name,
            actor,
          });
        }
      } else if (
        entityTarget.kind === "product" &&
        selectedZone &&
        selectedCategory
      ) {
        if (entityTarget.mode === "create") {
          await createPlanimetriaProduct({
            adminId: catalogAdminId,
            zoneId: selectedZone.id,
            categoryId: selectedCategory.id,
            nombre: name,
            orden: nextOrder(products),
            actor,
          });
        } else {
          await updatePlanimetriaProduct({
            adminId: catalogAdminId,
            product: entityTarget.item as PlanimetriaProduct,
            nombre: name,
            actor,
          });
        }
      }
      setEntityTarget(null);
    } catch (saveError) {
      setDialogError(
        messageFromError(saveError, "No se pudo guardar el registro."),
      );
    } finally {
      setSaving(false);
    }
  };

  const saveProductList = async (
    names: string[],
    meta: { duplicateCount: number; blankCount: number },
  ) => {
    if (!catalogAdminId || !selectedZone || !selectedCategory) return;
    setSaving(true);
    setDialogError("");
    try {
      const result = await createPlanimetriaProducts({
        adminId: catalogAdminId,
        zoneId: selectedZone.id,
        categoryId: selectedCategory.id,
        nombres: names,
        ordenInicial: nextOrder(products),
        actor,
      });
      const omitted = meta.duplicateCount + result.duplicateNames.length;
      setOrderStatus(
        `${result.createdCount} producto${result.createdCount === 1 ? "" : "s"} agregado${result.createdCount === 1 ? "" : "s"}.` +
          (omitted > 0
            ? ` ${omitted} duplicado${omitted === 1 ? "" : "s"} omitido${omitted === 1 ? "" : "s"}.`
            : ""),
      );
      setEntityTarget(null);
    } catch (saveError) {
      setDialogError(
        messageFromError(
          saveError,
          "No se pudo guardar la lista de productos.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const requestDelete = (kind: EntityKind, item: PlanimetriaEntity) => {
    setError("");
    try {
      if (kind === "zone") {
        assertEmptyPlanimetriaParent(
          (item as PlanimetriaZone).categoryCount,
          "zona",
        );
      }
      if (kind === "category") {
        assertEmptyPlanimetriaParent(
          (item as PlanimetriaCategory).productCount,
          "categoría",
        );
      }
      setDialogError("");
      setDeleteTarget({ kind, item });
    } catch (deleteError) {
      setError(
        messageFromError(deleteError, "No se puede eliminar el registro."),
      );
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !catalogAdminId) return;
    setSaving(true);
    setDialogError("");
    try {
      if (deleteTarget.kind === "zone") {
        await deletePlanimetriaZone({
          adminId: catalogAdminId,
          zone: deleteTarget.item as PlanimetriaZone,
          actor,
        });
      } else if (deleteTarget.kind === "category") {
        await deletePlanimetriaCategory({
          adminId: catalogAdminId,
          category: deleteTarget.item as PlanimetriaCategory,
          actor,
        });
      } else {
        await deletePlanimetriaProduct({
          adminId: catalogAdminId,
          product: deleteTarget.item as PlanimetriaProduct,
          actor,
        });
      }
      setDeleteTarget(null);
    } catch (deleteError) {
      setDialogError(
        messageFromError(deleteError, "No se pudo eliminar el registro."),
      );
    } finally {
      setSaving(false);
    }
  };

  const moveEntity = async (
    kind: EntityKind,
    item: PlanimetriaEntity,
    direction: PlanimetriaDirection,
  ) => {
    if (!catalogAdminId) return;
    if (searchKey) {
      setError("Limpie la búsqueda antes de cambiar el orden.");
      return;
    }
    setBusyId(item.id);
    setError("");
    setOrderStatus("");
    try {
      if (kind === "zone") {
        await reorderPlanimetriaZones({
          adminId: catalogAdminId,
          zones,
          itemId: item.id,
          direction,
          actor,
        });
      } else if (kind === "category") {
        await reorderPlanimetriaCategories({
          adminId: catalogAdminId,
          categories,
          itemId: item.id,
          direction,
          actor,
        });
      } else {
        await reorderPlanimetriaProducts({
          adminId: catalogAdminId,
          products,
          itemId: item.id,
          direction,
          actor,
        });
      }
      showToast(`${item.nombre} cambió de posición.`, "success");
    } catch (moveError) {
      setError(messageFromError(moveError, "No se pudo cambiar el orden."));
    } finally {
      setBusyId(null);
    }
  };

  const emptyText = searchKey
    ? "No hay coincidencias para la búsqueda."
    : level === "zones"
      ? "Aún no hay zonas registradas."
      : level === "categories"
        ? "Esta zona aún no tiene categorías."
        : "Esta categoría aún no tiene productos definidos.";
  const emptyAdminText =
    level === "zones"
      ? "Cree la primera zona para comenzar el catálogo."
      : level === "categories"
        ? "Agregue la primera categoría de esta zona."
        : "Agregue el primer producto mínimo de esta categoría.";

  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <nav aria-label="Ruta de Planimetría" className="mb-5">
        <ol className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-slate-400">
          <li>
            {level === "zones" ? (
              <span
                aria-current="page"
                className="min-w-0 break-words text-slate-200 [overflow-wrap:anywhere]"
              >
                Planimetría
              </span>
            ) : (
              <button
                type="button"
                onClick={goToZones}
                className="rounded-md hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
              >
                Planimetría
              </button>
            )}
          </li>
          {selectedZone && level !== "zones" && (
            <>
              <li aria-hidden="true">/</li>
              <li>
                {level === "categories" ? (
                  <span
                    aria-current="page"
                    className="min-w-0 break-words text-slate-200 [overflow-wrap:anywhere]"
                  >
                    {selectedZone.nombre}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => goToCategories()}
                    className="min-w-0 break-words rounded-md hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 [overflow-wrap:anywhere]"
                  >
                    {selectedZone.nombre}
                  </button>
                )}
              </li>
            </>
          )}
          {selectedCategory && level === "products" && (
            <>
              <li aria-hidden="true">/</li>
              <li
                aria-current="page"
                className="min-w-0 break-words text-slate-200 [overflow-wrap:anywhere]"
              >
                {selectedCategory.nombre}
              </li>
            </>
          )}
        </ol>
      </nav>

      <header className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {level !== "zones" && (
            <button
              type="button"
              onClick={
                level === "products" ? () => goToCategories() : goToZones
              }
              className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 px-3 text-sm text-slate-300 transition hover:border-cyan-400/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              Regresar
            </button>
          )}
          <h1 className="truncate text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
            {description}
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          {isSuperAdmin && (
            <div className="min-w-0 sm:w-64">
              <label
                htmlFor="planimetria-admin"
                className="block text-sm font-semibold text-slate-200"
              >
                Admin principal
              </label>
              <select
                id="planimetria-admin"
                value={selectedAdminId}
                onChange={(event) => setSelectedAdminId(event.target.value)}
                disabled={loadingAdmins || principalAdmins.length === 0}
                className="mt-2 min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-4 text-base text-white outline-none focus-visible:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400/25 disabled:opacity-50"
              >
                {loadingAdmins ? (
                  <option value="">Cargando admins…</option>
                ) : principalAdmins.length === 0 ? (
                  <option value="">Sin admins disponibles</option>
                ) : (
                  principalAdmins.map((admin) => (
                    <option key={admin.id} value={admin.id}>
                      {admin.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              disabled={!canCreate}
              className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus aria-hidden="true" className="h-5 w-5" />
              {level === "zones"
                ? "Nueva zona"
                : level === "categories"
                  ? "Nueva categoría"
                  : "Nuevo producto"}
            </button>
          )}
        </div>
      </header>

      <search className="mb-6 block">
        <label htmlFor="planimetria-search" className="sr-only">
          Buscar en {title}
        </label>
        <div className="relative max-w-xl">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500"
          />
          <input
            id="planimetria-search"
            name="buscar"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={`Buscar ${level === "zones" ? "zonas" : level === "categories" ? "categorías" : "productos"}`}
            className="min-h-12 w-full rounded-2xl border border-slate-700 bg-[#0d1117] pl-12 pr-4 text-base text-white outline-none placeholder:text-slate-500 focus-visible:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400/25"
          />
        </div>
      </search>

      {(adminDirectoryError || authError || activeLoadError || error) && (
        <div
          role="alert"
          className="mb-6 flex flex-col gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>
            {adminDirectoryError || authError || activeLoadError || error}
          </span>
          {(authError || activeLoadError) && (
            <button
              type="button"
              onClick={retryLoad}
              className="min-h-10 shrink-0 rounded-lg border border-rose-300/40 px-3 font-semibold text-white hover:bg-rose-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-200"
            >
              Reintentar
            </button>
          )}
        </div>
      )}

      {orderStatus && (
        <p
          role="status"
          className="mb-6 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
        >
          {orderStatus}
        </p>
      )}

      {loading ? (
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-label="Cargando contenido"
        >
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-44 animate-pulse rounded-3xl border border-slate-800 bg-[#0d1117]"
            />
          ))}
        </div>
      ) : authError || activeLoadError ? null : filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-700 bg-[#0d1117] px-6 py-14 text-center">
          <LayoutGrid
            aria-hidden="true"
            className="mx-auto h-10 w-10 text-slate-600"
          />
          <h2 className="mt-4 text-lg font-semibold text-white">{emptyText}</h2>
          {canManage && !searchKey && (
            <p className="mt-2 text-sm text-slate-400">{emptyAdminText}</p>
          )}
        </div>
      ) : level === "products" ? (
        <ol
          className={
            canManage
              ? "space-y-3"
              : "grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]"
          }
          role="list"
        >
          {(filteredItems as PlanimetriaProduct[]).map((product) => {
            const index = products.findIndex((item) => item.id === product.id);
            return (
              <li key={product.id}>
                <article className="rounded-2xl border border-slate-800 bg-[#0d1117] p-4 shadow-lg shadow-black/10 sm:p-5">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-200">
                      <Package aria-hidden="true" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-base font-semibold text-white">
                        {product.nombre}
                      </h2>
                      <p className="mt-1 text-sm text-slate-400">
                        Producto mínimo
                      </p>
                    </div>
                  </div>
                  {canManage && (
                    <div className="mt-4">
                      <ManagementActions
                        name={product.nombre}
                        first={index === 0}
                        last={index === products.length - 1}
                        busy={busyId === product.id}
                        reorderDisabled={Boolean(searchKey)}
                        onMove={(direction) =>
                          void moveEntity("product", product, direction)
                        }
                        onEdit={() => openEdit("product", product)}
                        onDelete={() => requestDelete("product", product)}
                      />
                    </div>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      ) : (
        <ul role="list" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {level === "zones"
            ? (filteredItems as PlanimetriaZone[]).map((zone) => {
                const index = zones.findIndex((item) => item.id === zone.id);
                const navigable = canManage || zone.categoryCount > 0;
                return (
                  <li key={zone.id}>
                    <article
                      className={`${styles.zoneCard} flex h-full min-h-52 flex-col rounded-3xl border p-5 shadow-xl shadow-black/15`}
                      style={
                        {
                          "--zone-color": zone.color,
                          "--zone-text-fallback": getPlanimetriaContrastText(
                            zone.color,
                          ),
                        } as CSSProperties
                      }
                    >
                      {navigable ? (
                        <button
                          type="button"
                          onClick={() => goToCategories(zone)}
                          className="group flex flex-1 flex-col text-left focus-visible:rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"
                        >
                          <span className="flex w-full items-start justify-between gap-3">
                            <span
                              className={`${styles.zoneIcon} inline-flex h-12 w-12 items-center justify-center rounded-2xl`}
                            >
                              <Folder aria-hidden="true" className="h-6 w-6" />
                            </span>
                            {zone.categoryCount > 0 && (
                              <ArrowRight
                                aria-hidden="true"
                                className="h-5 w-5 transition group-hover:translate-x-1"
                              />
                            )}
                          </span>
                          <h2 className="mt-5 break-words text-lg font-semibold">
                            {zone.nombre}
                          </h2>
                          <p className="mt-2 text-sm opacity-80">
                            {zone.categoryCount === 0
                              ? "Sin categorías"
                              : `${zone.categoryCount} ${zone.categoryCount === 1 ? "categoría" : "categorías"}`}
                          </p>
                        </button>
                      ) : (
                        <div className="flex flex-1 flex-col">
                          <span
                            className={`${styles.zoneIcon} inline-flex h-12 w-12 items-center justify-center rounded-2xl`}
                          >
                            <Folder aria-hidden="true" className="h-6 w-6" />
                          </span>
                          <h2 className="mt-5 break-words text-lg font-semibold">
                            {zone.nombre}
                          </h2>
                          <p className="mt-2 text-sm opacity-80">
                            Sin categorías
                          </p>
                        </div>
                      )}
                      {canManage && (
                        <div className="mt-4">
                          <ManagementActions
                            name={zone.nombre}
                            first={index === 0}
                            last={index === zones.length - 1}
                            busy={busyId === zone.id}
                            reorderDisabled={Boolean(searchKey)}
                            onMove={(direction) =>
                              void moveEntity("zone", zone, direction)
                            }
                            onEdit={() => openEdit("zone", zone)}
                            onDelete={() => requestDelete("zone", zone)}
                          />
                        </div>
                      )}
                    </article>
                  </li>
                );
              })
            : (filteredItems as PlanimetriaCategory[]).map((category) => {
                const index = categories.findIndex(
                  (item) => item.id === category.id,
                );
                return (
                  <li key={category.id}>
                    <article className="flex h-full min-h-52 flex-col rounded-3xl border border-emerald-400/20 bg-[#0d1117] p-5 shadow-xl shadow-black/15">
                      <button
                        type="button"
                        onClick={() => goToProducts(category)}
                        className="group flex flex-1 flex-col text-left focus-visible:rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-300"
                      >
                        <span className="flex w-full items-start justify-between gap-3">
                          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-200">
                            <LayoutGrid
                              aria-hidden="true"
                              className="h-6 w-6"
                            />
                          </span>
                          <ArrowRight
                            aria-hidden="true"
                            className="h-5 w-5 text-emerald-300 transition group-hover:translate-x-1"
                          />
                        </span>
                        <h2 className="mt-5 break-words text-lg font-semibold text-white">
                          {category.nombre}
                        </h2>
                        <p className="mt-2 text-sm text-slate-400">
                          {category.productCount === 0
                            ? "Sin productos definidos"
                            : `${category.productCount} ${category.productCount === 1 ? "producto" : "productos"}`}
                        </p>
                      </button>
                      {canManage && (
                        <div className="mt-4">
                          <ManagementActions
                            name={category.nombre}
                            first={index === 0}
                            last={index === categories.length - 1}
                            busy={busyId === category.id}
                            reorderDisabled={Boolean(searchKey)}
                            onMove={(direction) =>
                              void moveEntity("category", category, direction)
                            }
                            onEdit={() => openEdit("category", category)}
                            onDelete={() => requestDelete("category", category)}
                          />
                        </div>
                      )}
                    </article>
                  </li>
                );
              })}
        </ul>
      )}

      <EntityDialog
        open={Boolean(entityTarget)}
        mode={entityTarget?.mode || "create"}
        entityLabel={entityLabels[entityTarget?.kind || "zone"]}
        initialName={entityTarget?.item?.nombre || ""}
        initialColor={
          entityTarget?.kind === "zone"
            ? (entityTarget.item as PlanimetriaZone | undefined)?.color ||
              DEFAULT_PLANIMETRIA_ZONE_COLOR
            : undefined
        }
        allowBulk={
          entityTarget?.kind === "product" && entityTarget.mode === "create"
        }
        saving={saving}
        error={dialogError}
        onRequestClose={() => {
          if (!saving) setEntityTarget(null);
        }}
        onSave={saveEntity}
        onSaveMany={saveProductList}
      />
      <DeleteDialog
        open={Boolean(deleteTarget)}
        entityName={deleteTarget?.item.nombre || ""}
        entityLabel={entityLabels[deleteTarget?.kind || "zone"]}
        deleting={saving}
        error={dialogError}
        onRequestClose={() => {
          if (!saving) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
      />
    </section>
  );
}
