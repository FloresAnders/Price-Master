import type { Metadata } from "next";

import PuntoVenta from "@/components/xpruebas/PuntoVenta";

export const metadata: Metadata = {
  title: "Punto de venta | Time Master",
  description:
    "Punto de venta de Time Master con productos locales y ventas sin persistencia.",
};

export default function PuntoVentaPage() {
  return <PuntoVenta />;
}
