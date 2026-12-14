import { queueEmailFromClient } from "@/services/email-client";
import {
  buildFondoDeletionEmailTemplate,
  type FondoDeletionEmailContext,
  type FondoDeletionKind,
} from "@/services/email-templates/fondo-deletion";
import {
  APERTURA_FONDO_PROVIDER_CODE,
  CIERRE_FONDO_VENTAS_PROVIDER_NAME,
} from "../../constants";

type MovementLike = {
  providerCode?: string | null;
  turno?: "D" | "N" | null;
  sinTurno?: boolean | null;
  criticalDeletionKind?: FondoDeletionKind | null;
};

type ProviderLike = {
  code: string;
  name?: string | null;
};

const normalizeLabel = (value: unknown): string =>
  String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");

export const resolveFondoDeletionKind = (
  entry: MovementLike,
  providers: readonly ProviderLike[],
): Exclude<FondoDeletionKind, "daily-closing"> | null => {
  const providerCode = normalizeLabel(entry.providerCode);
  if (
    entry.criticalDeletionKind === "cash-opening" ||
    providerCode === normalizeLabel(APERTURA_FONDO_PROVIDER_CODE)
  ) {
    return "cash-opening";
  }

  if (
    entry.criticalDeletionKind === "sales-fund-closing" ||
    entry.turno === "D" ||
    entry.turno === "N" ||
    entry.sinTurno === true
  ) {
    return "sales-fund-closing";
  }

  const providerName = normalizeLabel(
    providers.find(
      (provider) => normalizeLabel(provider.code) === providerCode,
    )?.name,
  );
  const salesClosingName = normalizeLabel(CIERRE_FONDO_VENTAS_PROVIDER_NAME);
  if (providerCode === salesClosingName || providerName === salesClosingName) {
    return "sales-fund-closing";
  }
  return null;
};

export type FondoDeletionDeliveryResult =
  | { status: "sent" }
  | { status: "skipped"; reason: "missing-recipient" }
  | { status: "failed"; error: string };

export const queueFondoDeletionEmail = async (
  context: FondoDeletionEmailContext & { to?: string | null },
): Promise<FondoDeletionDeliveryResult> => {
  const to = String(context.to || "").trim();
  if (!to) return { status: "skipped", reason: "missing-recipient" };

  try {
    const template = buildFondoDeletionEmailTemplate(context);
    await queueEmailFromClient({
      to,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
    return { status: "sent" };
  } catch (error) {
    return {
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
