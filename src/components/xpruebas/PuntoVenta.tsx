"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  BadgeDollarSign,
  Banknote,
  CreditCard,
  Minus,
  PackageSearch,
  Plus,
  ReceiptText,
  Search,
  ShoppingCart,
  Trash2,
  UserRound,
  X,
} from "lucide-react";

import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  addPuntoVentaProduct,
  addPuntoVentaSale,
  clearPuntoVentaSales,
  getPuntoVentaProducts,
  getPuntoVentaSales,
  type PuntoVentaSale,
} from "@/services/puntoVentaProductsDb";

export interface CatalogProduct {
  id: string;
  name: string;
  price: number;
}

export interface CartItem extends CatalogProduct {
  quantity: number;
}

const CURRENCY_FORMATTER = new Intl.NumberFormat("es-CR", {
  style: "currency",
  currency: "CRC",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const INPUT_INTEGER_FORMATTER = new Intl.NumberFormat("es-CR", {
  maximumFractionDigits: 0,
});
const FORM_CONTROL_CLASS_NAME =
  "h-11 w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] text-base text-[var(--foreground)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--muted)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--card-bg)] sm:text-sm";

function sanitizeCRCInput(value: string): string {
  const stripped = value.replace(/\s/g, "").replace(/[^\d.,]/g, "");
  const decimalIndex = Math.max(
    stripped.lastIndexOf(","),
    stripped.lastIndexOf("."),
  );
  if (decimalIndex === -1) return stripped.replace(/[.,]/g, "");

  const integerPart = stripped.slice(0, decimalIndex).replace(/[.,]/g, "");
  const fractionPart = stripped
    .slice(decimalIndex + 1)
    .replace(/[.,]/g, "")
    .slice(0, 2);
  return fractionPart.length > 0
    ? `${integerPart}.${fractionPart}`
    : `${integerPart}.`;
}

function formatCRCInput(value: string): string {
  if (!value) return "";
  const normalized = sanitizeCRCInput(value);
  const [integerPart, fractionPart] = normalized.split(".");
  const formattedInteger = INPUT_INTEGER_FORMATTER.format(
    Number(integerPart || "0"),
  );
  const suffix = normalized.includes(".") ? `,${fractionPart ?? ""}` : "";
  return `₡ ${formattedInteger}${suffix}`;
}

export function calculateCartTotal(items: CartItem[]): number {
  const total = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

export function addProductToCart(
  items: CartItem[],
  product: CatalogProduct,
  quantity: number,
): CartItem[] {
  const safeQuantity =
    Number.isFinite(quantity) && quantity >= 1 ? Math.floor(quantity) : 1;
  const existingItem = items.find((item) => item.id === product.id);

  if (!existingItem) {
    return [...items, { ...product, quantity: safeQuantity }];
  }

  return items.map((item) =>
    item.id === product.id
      ? { ...item, quantity: item.quantity + safeQuantity }
      : item,
  );
}

export function removeCartItem(
  items: CartItem[],
  productId: string,
): CartItem[] {
  return items.filter((item) => item.id !== productId);
}

type SaleType = "cash" | "credit";

export default function PuntoVenta() {
  const [customer, setCustomer] = useState("");
  const [saleType, setSaleType] = useState<SaleType>("cash");
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [status, setStatus] = useState("");
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [newProductName, setNewProductName] = useState("");
  const [newProductPrice, setNewProductPrice] = useState("");
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [productFormError, setProductFormError] = useState("");
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [amountReceived, setAmountReceived] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [invoiceSaveError, setInvoiceSaveError] = useState("");
  const [isSavingSale, setIsSavingSale] = useState(false);
  const [completedSales, setCompletedSales] = useState<PuntoVentaSale[]>([]);
  const [isSalesLoading, setIsSalesLoading] = useState(true);
  const [salesError, setSalesError] = useState("");
  const [isClearSalesModalOpen, setIsClearSalesModalOpen] = useState(false);
  const [isClearingSales, setIsClearingSales] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<CartItem | null>(null);
  const paymentInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let isActive = true;

    getPuntoVentaProducts()
      .then((products) => {
        if (!isActive) return;
        setCatalog(products);
        setSelectedProductId((currentId) =>
          products.some((product) => product.id === currentId)
            ? currentId
            : (products[0]?.id ?? ""),
        );
      })
      .catch(() => {
        if (!isActive) return;
        setStatus("No se pudo cargar el catálogo local de productos.");
      })
      .finally(() => {
        if (isActive) setIsCatalogLoading(false);
      });

    getPuntoVentaSales()
      .then((sales) => {
        if (isActive) setCompletedSales(sales);
      })
      .catch((error: unknown) => {
        if (!isActive) return;
        const message =
          error instanceof Error ? error.message : "Error desconocido";
        setSalesError(`No se pudieron cargar las ventas guardadas: ${message}`);
      })
      .finally(() => {
        if (isActive) setIsSalesLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, []);

  const selectedProduct = catalog.find(
    (product) => product.id === selectedProductId,
  );
  const total = useMemo(() => calculateCartTotal(cart), [cart]);
  const formattedTotal = CURRENCY_FORMATTER.format(total);
  const completedSalesTotal = useMemo(
    () => completedSales.reduce((sum, sale) => sum + sale.total, 0),
    [completedSales],
  );
  const changeDue = (Number(amountReceived) || 0) - total;

  const resetProductForm = () => {
    setNewProductName("");
    setNewProductPrice("");
    setProductFormError("");
  };

  const closeProductModal = () => {
    if (isSavingProduct) return;
    setIsProductModalOpen(false);
    resetProductForm();
  };

  const handleSaveProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(newProductPrice);

    if (!newProductName.trim()) {
      setProductFormError("Ingresa el nombre del producto.");
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setProductFormError("Ingresa un precio mayor que cero.");
      return;
    }

    setIsSavingProduct(true);
    setProductFormError("");
    try {
      const product = await addPuntoVentaProduct({
        name: newProductName,
        price,
      });
      setCatalog((currentCatalog) => [...currentCatalog, product]);
      setSelectedProductId(product.id);
      setStatus(`${product.name} guardado en el catálogo local.`);
      setIsProductModalOpen(false);
      resetProductForm();
    } catch (error) {
      setProductFormError(
        error instanceof Error
          ? error.message
          : "No se pudo guardar el producto.",
      );
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleAddProduct = () => {
    if (!selectedProduct) {
      setStatus("Crea un producto local antes de agregarlo a la venta.");
      return;
    }

    setCart((currentCart) =>
      addProductToCart(currentCart, selectedProduct, quantity),
    );
    setQuantity(1);
    setStatus(`${selectedProduct.name} agregado a la venta.`);
  };

  const handleRemoveProduct = (productId: string) => {
    const item = cart.find((cartItem) => cartItem.id === productId);
    if (item) setPendingRemoval(item);
  };

  const handleAdjustCartQuantity = (item: CartItem, change: number) => {
    const nextQuantity = item.quantity + change;
    if (nextQuantity <= 0) {
      setPendingRemoval(item);
      return;
    }

    setCart((currentCart) =>
      currentCart.map((cartItem) =>
        cartItem.id === item.id
          ? { ...cartItem, quantity: nextQuantity }
          : cartItem,
      ),
    );
    setStatus(`Cantidad de ${item.name}: ${nextQuantity}.`);
  };

  const confirmRemoveProduct = () => {
    if (!pendingRemoval) return;
    setCart((currentCart) =>
      removeCartItem(currentCart, pendingRemoval.id),
    );
    setStatus(`${pendingRemoval.name} eliminado de la venta.`);
    setPendingRemoval(null);
  };

  const renderQuantityControls = (item: CartItem) => (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        aria-label={`Disminuir cantidad de ${item.name}`}
        onClick={() => handleAdjustCartQuantity(item, -1)}
        className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-[var(--input-border)] text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
      >
        <Minus aria-hidden="true" className="h-4 w-4" />
      </button>
      <span className="min-w-6 text-center font-semibold tabular-nums text-[var(--foreground)]">
        {item.quantity}
      </span>
      <button
        type="button"
        aria-label={`Aumentar cantidad de ${item.name}`}
        onClick={() => handleAdjustCartQuantity(item, 1)}
        className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-lg border border-[var(--input-border)] text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
      >
        <Plus aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );

  const handleInvoice = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (cart.length === 0) {
      setStatus("Agrega al menos un producto antes de facturar.");
      return;
    }

    setAmountReceived(String(total));
    setPaymentError("");
    setInvoiceSaveError("");
    setIsInvoiceModalOpen(true);
  };

  const closeInvoiceModal = () => {
    if (isSavingSale) return;
    setIsInvoiceModalOpen(false);
    setPaymentError("");
    setInvoiceSaveError("");
  };

  const handleConfirmInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingSale) return;

    const received = saleType === "cash" ? Number(amountReceived) : 0;
    if (saleType === "cash" && (!Number.isFinite(received) || received < total)) {
      setPaymentError("El monto pagado debe ser igual o mayor al total.");
      paymentInputRef.current?.focus();
      return;
    }

    const customerName = customer.trim() || "Cliente general";
    const saleTypeLabel = saleType === "cash" ? "Contado" : "Crédito";
    setIsSavingSale(true);
    setInvoiceSaveError("");
    try {
      const sale = await addPuntoVentaSale({
        customer: customerName,
        saleType,
        items: cart.map((item) => ({ ...item })),
        total,
        received,
        change: saleType === "cash" ? received - total : 0,
      });
      setCompletedSales((sales) => [sale, ...sales]);
      setSalesError("");
      setStatus(
        `Venta guardada en este dispositivo: ${customerName}, ${saleTypeLabel}, ${formattedTotal}.`,
      );
      setCart([]);
      setCustomer("");
      setAmountReceived("");
      setIsInvoiceModalOpen(false);
      setPaymentError("");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Error desconocido";
      setInvoiceSaveError(`No se pudo guardar la venta local: ${message}`);
    } finally {
      setIsSavingSale(false);
    }
  };

  const handleClearSales = async () => {
    if (isClearingSales || completedSales.length === 0) return;

    setIsClearingSales(true);
    setSalesError("");
    try {
      await clearPuntoVentaSales();
      setCompletedSales([]);
      setIsClearSalesModalOpen(false);
      setStatus("Ventas eliminadas de este dispositivo.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Error desconocido";
      setSalesError(`No se pudieron eliminar las ventas guardadas: ${message}`);
    } finally {
      setIsClearingSales(false);
    }
  };

  return (
    <section
      aria-labelledby="point-of-sale-title"
      className="w-full px-4 py-6 sm:px-6 sm:py-8"
    >
      <div className="mx-auto w-full max-w-7xl">
        <div className="mb-6 flex items-center gap-4">
          <div
            aria-hidden="true"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--primary)] text-white shadow-lg"
          >
            <ShoppingCart className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1
                id="point-of-sale-title"
                className="text-2xl font-bold tracking-tight text-[var(--foreground)] sm:text-3xl"
              >
                Punto de venta
              </h1>
              <button
                type="button"
                aria-label="Agregar producto local"
                title="Agregar producto local"
                onClick={() => setIsProductModalOpen(true)}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--primary)] text-white shadow-md transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
              >
                <Plus aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Catálogo guardado localmente en este dispositivo.
            </p>
          </div>
        </div>

        <form
          aria-labelledby="point-of-sale-title"
          onSubmit={handleInvoice}
          className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]"
        >
          <div className="min-w-0 space-y-5">
            <div className="grid gap-5 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-5 shadow-xl shadow-slate-950/5 md:grid-cols-[1.1fr_1fr] md:p-6">
              <div>
                <label
                  htmlFor="pos-customer"
                  className="mb-2 block text-sm font-semibold text-[var(--foreground)]"
                >
                  Cliente
                </label>
                <div className="relative">
                  <UserRound
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--muted-foreground)]"
                  />
                  <input
                    id="pos-customer"
                    name="customer"
                    type="text"
                    autoComplete="name"
                    value={customer}
                    onChange={(event) => setCustomer(event.target.value)}
                    placeholder="Ingrese nombre del cliente..."
                    className={`${FORM_CONTROL_CLASS_NAME} py-2 pl-11 pr-3 placeholder:text-[var(--muted-foreground)]`}
                  />
                </div>
              </div>

              <fieldset>
                <legend className="mb-2 text-sm font-semibold text-[var(--foreground)]">
                  Tipo de venta
                </legend>
                <div className="grid min-h-12 grid-cols-2 rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] p-1">
                  <div>
                    <input
                      id="sale-type-cash"
                      className="peer sr-only"
                      type="radio"
                      name="saleType"
                      value="cash"
                      checked={saleType === "cash"}
                      onChange={() => setSaleType("cash")}
                    />
                    <label
                      htmlFor="sale-type-cash"
                      className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--muted-foreground)] transition-colors peer-checked:bg-[var(--primary)] peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)]"
                    >
                      <Banknote aria-hidden="true" className="h-4 w-4" />
                      Contado
                    </label>
                  </div>
                  <div>
                    <input
                      id="sale-type-credit"
                      className="peer sr-only"
                      type="radio"
                      name="saleType"
                      value="credit"
                      checked={saleType === "credit"}
                      onChange={() => setSaleType("credit")}
                    />
                    <label
                      htmlFor="sale-type-credit"
                      className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--muted-foreground)] transition-colors peer-checked:bg-[var(--primary)] peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)]"
                    >
                      <CreditCard aria-hidden="true" className="h-4 w-4" />
                      Crédito
                    </label>
                  </div>
                </div>
              </fieldset>
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-5 shadow-xl shadow-slate-950/5 md:p-6">
              <div className="mb-5 flex items-center gap-3">
                <PackageSearch
                  aria-hidden="true"
                  className="h-6 w-6 text-[var(--primary)]"
                />
                <h2 className="text-xl font-bold text-[var(--foreground)]">
                  Agregar producto
                </h2>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(13rem,2fr)_minmax(7rem,0.65fr)_minmax(8rem,0.8fr)_auto] xl:items-end">
                <div>
                  <label
                    htmlFor="pos-product"
                    className="mb-2 block text-sm font-semibold text-[var(--foreground)]"
                  >
                    Producto
                  </label>
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--muted-foreground)]"
                    />
                    <select
                      id="pos-product"
                      name="product"
                      value={selectedProductId}
                      disabled={isCatalogLoading || catalog.length === 0}
                      onChange={(event) =>
                        setSelectedProductId(event.target.value)
                      }
                      className={`${FORM_CONTROL_CLASS_NAME} appearance-none py-2 pl-11 pr-9 disabled:cursor-not-allowed disabled:opacity-60`}
                    >
                      {catalog.length === 0 ? (
                        <option value="">
                          {isCatalogLoading
                            ? "Cargando catálogo..."
                            : "Sin productos registrados"}
                        </option>
                      ) : (
                        catalog.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="pos-quantity"
                    className="mb-2 block text-sm font-semibold text-[var(--foreground)]"
                  >
                    Cantidad
                  </label>
                  <input
                    id="pos-quantity"
                    name="quantity"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={quantity}
                    onChange={(event) =>
                      setQuantity(Math.max(1, Number(event.target.value) || 1))
                    }
                    className={`${FORM_CONTROL_CLASS_NAME} px-3 py-2`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="pos-price"
                    className="mb-2 block text-sm font-semibold text-[var(--foreground)]"
                  >
                    Precio
                  </label>
                  <input
                    id="pos-price"
                    name="price"
                    type="text"
                    readOnly
                    value={CURRENCY_FORMATTER.format(selectedProduct?.price ?? 0)}
                    className={`${FORM_CONTROL_CLASS_NAME} px-3 py-2 font-semibold`}
                  />
                </div>

                <button
                  type="button"
                  disabled={!selectedProduct || isCatalogLoading}
                  onClick={handleAddProduct}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--button-bg)] px-5 py-3 font-semibold text-[var(--button-text)] transition-colors hover:bg-[var(--button-hover)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:col-span-2 xl:col-span-1"
                >
                  <Plus aria-hidden="true" className="h-5 w-5" />
                  Agregar producto
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-3 shadow-xl shadow-slate-950/5 sm:p-5">
              {cart.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--muted-foreground)]">
                  No hay productos en la venta.
                </p>
              ) : (
                <>
                  <div
                    aria-label="Productos agregados a la venta en móvil"
                    className="space-y-2 sm:hidden"
                  >
                    {cart.map((item) => (
                      <article
                        key={item.id}
                        aria-label={item.name}
                        className="rounded-xl border border-[var(--border)] bg-[var(--input-bg)] p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="min-w-0 break-words font-semibold text-[var(--foreground)]">
                            {item.name}
                          </h3>
                          <button
                            type="button"
                            aria-label={`Eliminar ${item.name}`}
                            onClick={() => handleRemoveProduct(item.id)}
                            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-red-500/10 hover:text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                          >
                            <Trash2 aria-hidden="true" className="h-5 w-5" />
                          </button>
                        </div>
                        <dl className="mt-2 grid grid-cols-2 gap-3 text-xs">
                          <div className="col-span-2 flex items-center justify-between gap-2">
                            <dt className="text-[var(--muted-foreground)]">
                              Cantidad
                            </dt>
                            <dd>
                              {renderQuantityControls(item)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[var(--muted-foreground)]">
                              Precio
                            </dt>
                            <dd className="mt-0.5 font-semibold text-[var(--foreground)] tabular-nums">
                              {CURRENCY_FORMATTER.format(item.price)}
                            </dd>
                          </div>
                          <div className="text-right">
                            <dt className="text-[var(--muted-foreground)]">
                              Subtotal
                            </dt>
                            <dd className="mt-0.5 font-bold text-[var(--foreground)] tabular-nums">
                              {CURRENCY_FORMATTER.format(
                                item.price * item.quantity,
                              )}
                            </dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>

                  <div
                    role="region"
                    aria-labelledby="cart-caption"
                    tabIndex={0}
                    className="hidden max-w-full overflow-x-auto rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:block"
                  >
                    <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-left">
                      <caption id="cart-caption" className="sr-only">
                        Productos agregados a la venta
                      </caption>
                      <thead className="bg-[var(--muted)] text-sm text-[var(--foreground)]">
                        <tr>
                          <th scope="col" className="rounded-l-xl px-4 py-3 font-semibold">
                            Producto
                          </th>
                          <th scope="col" className="px-4 py-3 text-center font-semibold">
                            Cantidad
                          </th>
                          <th scope="col" className="px-4 py-3 text-right font-semibold">
                            Precio
                          </th>
                          <th scope="col" className="px-4 py-3 text-right font-semibold">
                            Subtotal
                          </th>
                          <th scope="col" className="rounded-r-xl px-4 py-3 text-center font-semibold">
                            Acciones
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {cart.map((item) => (
                          <tr key={item.id} className="text-[var(--foreground)]">
                            <th
                              scope="row"
                              className="border-b border-[var(--border)] px-4 py-4 font-semibold"
                            >
                              {item.name}
                            </th>
                            <td className="border-b border-[var(--border)] px-4 py-4 text-center">
                              {renderQuantityControls(item)}
                            </td>
                            <td className="border-b border-[var(--border)] px-4 py-4 text-right tabular-nums">
                              {CURRENCY_FORMATTER.format(item.price)}
                            </td>
                            <td className="border-b border-[var(--border)] px-4 py-4 text-right font-semibold tabular-nums">
                              {CURRENCY_FORMATTER.format(
                                item.price * item.quantity,
                              )}
                            </td>
                            <td className="border-b border-[var(--border)] px-4 py-3 text-center">
                              <button
                                type="button"
                                aria-label={`Eliminar ${item.name}`}
                                onClick={() => handleRemoveProduct(item.id)}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-red-500/10 hover:text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                              >
                                <Trash2 aria-hidden="true" className="h-5 w-5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>

          <aside className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-5 shadow-xl shadow-slate-950/5 lg:sticky lg:top-6 lg:p-6">
            <div className="rounded-2xl border border-blue-500/15 bg-gradient-to-br from-cyan-500/10 via-blue-500/10 to-indigo-500/10 p-6">
              <div className="flex items-center gap-3 text-[var(--foreground)]">
                <BadgeDollarSign
                  aria-hidden="true"
                  className="h-6 w-6 text-[var(--primary)]"
                />
                <h2 className="text-xl font-bold">Total</h2>
              </div>
              <output
                name="total"
                aria-label="Total de la venta"
                className="mt-5 block break-words text-4xl font-black tracking-tight text-[var(--foreground)] tabular-nums sm:text-5xl"
              >
                {formattedTotal}
              </output>
              <p className="mt-3 text-sm text-[var(--muted-foreground)]">
                {cart.length} {cart.length === 1 ? "producto" : "productos"} en
                la venta
              </p>
            </div>

            <button
              type="submit"
              className="mt-5 flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-[var(--primary)] px-5 py-4 text-lg font-bold text-white shadow-lg transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <ReceiptText aria-hidden="true" className="h-6 w-6" />
              <span>Facturar</span>
              <span className="text-sm font-semibold opacity-80">
                {formattedTotal}
              </span>
            </button>

            <div className="mt-5 flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--input-bg)] p-4">
              <Banknote
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]"
              />
              <p className="text-sm leading-6 text-[var(--muted-foreground)]">
                Esta pantalla es una demostración local. Ventas se guardan en
                IndexedDB de este dispositivo; no se envían.
              </p>
            </div>

            <p
              role="status"
              aria-live="polite"
              className="mt-4 min-h-12 text-sm leading-6 text-[var(--foreground)]"
            >
              {status}
            </p>
          </aside>
        </form>

        <section
          aria-labelledby="completed-sales-title"
          className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-5 shadow-xl shadow-slate-950/5 md:p-6"
        >
          {salesError ? (
            <p role="alert" className="mb-4 text-sm font-medium text-red-600">
              {salesError}
            </p>
          ) : null}
          <details>
            <summary
              id="completed-sales-title"
              className="cursor-pointer text-lg font-bold text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)]"
            >
              Ventas realizadas ({completedSales.length})
            </summary>
            {isSalesLoading ? (
              <p className="mt-4 text-sm text-[var(--muted-foreground)]">
                Cargando ventas guardadas...
              </p>
            ) : completedSales.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--muted-foreground)]">
                Aún no hay ventas guardadas en este dispositivo.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border)]">
                {completedSales.map((sale) => (
                  <li key={sale.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h3 className="font-semibold text-[var(--foreground)]">
                        {sale.customer} · {sale.saleType === "cash" ? "Contado" : "Crédito"}
                      </h3>
                      <time
                        dateTime={sale.createdAt}
                        className="text-sm text-[var(--muted-foreground)]"
                      >
                        {new Date(sale.createdAt).toLocaleString("es-CR")}
                      </time>
                    </div>
                    <ul className="mt-2 space-y-1 text-sm text-[var(--muted-foreground)]">
                      {sale.items.map((item) => (
                        <li key={item.id}>
                          {item.quantity} × {item.name} —{" "}
                          {CURRENCY_FORMATTER.format(item.price * item.quantity)}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
                      <span className="font-semibold text-[var(--foreground)]">
                        Total: {CURRENCY_FORMATTER.format(sale.total)}
                      </span>
                      {sale.saleType === "cash" ? (
                        <span className="text-[var(--muted-foreground)]">
                          Recibido: {CURRENCY_FORMATTER.format(sale.received)} ·
                          Vuelto: {CURRENCY_FORMATTER.format(sale.change)}
                        </span>
                      ) : (
                        <span className="text-[var(--muted-foreground)]">
                          Pendiente: {CURRENCY_FORMATTER.format(sale.total)}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </details>
          {!isSalesLoading && completedSales.length > 0 ? (
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setSalesError("");
                  setIsClearSalesModalOpen(true);
                }}
                className="min-h-11 rounded-lg border border-red-500/40 px-4 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40"
              >
                Limpiar ventas
              </button>
            </div>
          ) : null}
          <p className="mt-5 border-t border-[var(--border)] pt-4 text-right text-lg font-bold text-[var(--foreground)]">
            Total de ventas: {CURRENCY_FORMATTER.format(completedSalesTotal)}
          </p>
        </section>
      </div>

      <ModalDialog
        open={isInvoiceModalOpen}
        dismissible={!isSavingSale}
        onRequestClose={closeInvoiceModal}
        aria-labelledby="invoice-confirmation-title"
        aria-describedby={
          invoiceSaveError
            ? "invoice-confirmation-description invoice-save-error"
            : "invoice-confirmation-description"
        }
        className="w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-0 text-[var(--foreground)] shadow-2xl"
      >
        <form onSubmit={handleConfirmInvoice} className="p-5 sm:p-6">
          <h2 id="invoice-confirmation-title" className="text-xl font-bold">
            Confirmar venta
          </h2>
          <p
            id="invoice-confirmation-description"
            className="mt-1 text-sm text-[var(--muted-foreground)]"
          >
            Total a pagar: {formattedTotal}
          </p>

          {saleType === "cash" ? (
            <div className="mt-5">
              <label
                htmlFor="pos-amount-received"
                className="mb-2 block text-sm font-semibold"
              >
                Monto pagado
              </label>
              <input
                id="pos-amount-received"
                name="amountReceived"
                type="text"
                inputMode="decimal"
                required
                autoFocus
                disabled={isSavingSale}
                ref={paymentInputRef}
                value={formatCRCInput(amountReceived)}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  setAmountReceived(sanitizeCRCInput(event.target.value));
                  setPaymentError("");
                }}
                aria-describedby={
                  paymentError
                    ? "pos-change-due pos-payment-error"
                    : "pos-change-due"
                }
                aria-invalid={paymentError ? true : undefined}
                className={`${FORM_CONTROL_CLASS_NAME} px-3 py-2 tabular-nums`}
              />
              <div
                id="pos-change-due"
                aria-live="polite"
                className="mt-4 rounded-xl border border-[var(--input-border)] bg-[var(--muted)]/10 px-4 py-4"
              >
                <span className="block text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Vuelto
                </span>
                <output className="mt-1 block break-words text-4xl font-black tabular-nums text-[var(--foreground)] sm:text-5xl">
                  {CURRENCY_FORMATTER.format(changeDue)}
                </output>
              </div>
              {paymentError ? (
                <p
                  id="pos-payment-error"
                  role="alert"
                  className="mt-2 text-sm font-medium text-red-600"
                >
                  {paymentError}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="mt-5 rounded-xl bg-[var(--input-bg)] p-4 text-sm text-[var(--muted-foreground)]">
              Venta a crédito: el monto queda pendiente y no se calcula vuelto.
            </p>
          )}

          {invoiceSaveError ? (
            <p
              id="invoice-save-error"
              role="alert"
              className="mt-4 text-sm font-medium text-red-600"
            >
              {invoiceSaveError}
            </p>
          ) : null}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={isSavingSale}
              onClick={closeInvoiceModal}
              className="min-h-12 rounded-xl border border-[var(--border)] px-4 py-3 font-semibold transition hover:bg-[var(--muted)] disabled:cursor-wait disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSavingSale}
              className="min-h-12 rounded-xl bg-[var(--primary)] px-4 py-3 font-semibold text-white transition hover:brightness-110 disabled:cursor-wait disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              {isSavingSale ? "Guardando..." : "Confirmar venta"}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={pendingRemoval !== null}
        onRequestClose={() => setPendingRemoval(null)}
        aria-labelledby="remove-product-title"
        aria-describedby="remove-product-description"
        className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] p-0 text-[var(--foreground)] shadow-2xl"
      >
        <div className="p-5">
          <h2 id="remove-product-title" className="text-lg font-bold">
            ¿Eliminar producto?
          </h2>
          <p
            id="remove-product-description"
            className="mt-2 text-sm text-[var(--muted-foreground)]"
          >
            {pendingRemoval?.name} se quitará de la venta.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              autoFocus
              onClick={() => setPendingRemoval(null)}
              className="min-h-11 rounded-lg border border-[var(--input-border)] px-3 py-2 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmRemoveProduct}
              className="min-h-11 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              Eliminar
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={isClearSalesModalOpen}
        dismissible={!isClearingSales}
        onRequestClose={() => {
          if (!isClearingSales) setIsClearSalesModalOpen(false);
        }}
        aria-labelledby="clear-sales-title"
        aria-describedby="clear-sales-description"
        className="w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] p-0 text-[var(--foreground)] shadow-2xl"
      >
        <div className="p-5">
          <h2 id="clear-sales-title" className="text-lg font-bold">
            ¿Limpiar ventas guardadas?
          </h2>
          <p
            id="clear-sales-description"
            className="mt-2 text-sm text-[var(--muted-foreground)]"
          >
            Se eliminará todo el historial de ventas de este dispositivo. Esta
            acción no se puede deshacer.
          </p>
          {salesError ? (
            <p role="alert" className="mt-3 text-sm font-medium text-red-600">
              {salesError}
            </p>
          ) : null}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              autoFocus
              disabled={isClearingSales}
              onClick={() => setIsClearSalesModalOpen(false)}
              className="min-h-11 rounded-lg border border-[var(--input-border)] px-3 py-2 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20 disabled:cursor-wait disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isClearingSales}
              onClick={handleClearSales}
              className="min-h-11 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-wait disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              {isClearingSales ? "Limpiando..." : "Limpiar ventas"}
            </button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={isProductModalOpen}
        dismissible={!isSavingProduct}
        onRequestClose={closeProductModal}
        aria-labelledby="new-product-title"
        aria-describedby="new-product-description"
        className="w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-0 text-[var(--foreground)] shadow-2xl"
      >
        <form onSubmit={handleSaveProduct} className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="new-product-title" className="text-xl font-bold">
                Nuevo producto
              </h2>
              <p
                id="new-product-description"
                className="mt-1 text-sm text-[var(--muted-foreground)]"
              >
                Se guardará localmente en este dispositivo.
              </p>
            </div>
            <button
              type="button"
              aria-label="Cerrar"
              disabled={isSavingProduct}
              onClick={closeProductModal}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-[var(--muted-foreground)] transition hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:cursor-wait disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="new-product-name"
                className="mb-2 block text-sm font-semibold"
              >
                Nombre del producto
              </label>
              <input
                id="new-product-name"
                name="productName"
                type="text"
                required
                maxLength={120}
                autoFocus
                autoComplete="off"
                value={newProductName}
                onChange={(event) => setNewProductName(event.target.value)}
                className={`${FORM_CONTROL_CLASS_NAME} px-3 py-2`}
              />
            </div>

            <div>
              <label
                htmlFor="new-product-price"
                className="mb-2 block text-sm font-semibold"
              >
                Precio del producto
              </label>
              <input
                id="new-product-price"
                name="productPrice"
                type="text"
                inputMode="decimal"
                required
                value={formatCRCInput(newProductPrice)}
                onChange={(event) =>
                  setNewProductPrice(sanitizeCRCInput(event.target.value))
                }
                className={`${FORM_CONTROL_CLASS_NAME} px-3 py-2 tabular-nums`}
              />
            </div>
          </div>

          {productFormError ? (
            <p role="alert" className="mt-4 text-sm font-medium text-red-600">
              {productFormError}
            </p>
          ) : null}

          <div className="mt-6 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={isSavingProduct}
              onClick={closeProductModal}
              className="min-h-12 rounded-xl border border-[var(--border)] px-4 py-3 font-semibold transition hover:bg-[var(--muted)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSavingProduct}
              className="min-h-12 rounded-xl bg-[var(--primary)] px-4 py-3 font-semibold text-white transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
            >
              {isSavingProduct ? "Guardando..." : "Guardar producto"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </section>
  );
}
