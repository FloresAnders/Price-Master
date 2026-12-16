import type { Metadata } from "next";

import PlanimetriaClient from "./PlanimetriaClient";

export const metadata: Metadata = {
  title: "Planimetría | Time Master",
  description: "Consulta y gestión de zonas, categorías y productos mínimos.",
};

export default function PlanimetriaPage() {
  return <PlanimetriaClient />;
}
