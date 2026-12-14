export type FondoDeletionKind =
  | "cash-opening"
  | "sales-fund-closing"
  | "daily-closing";

export type FondoDeletionEmailContext = {
  company: string;
  deletionKind: FondoDeletionKind;
  originalDateISO: string;
  deletedAtISO: string;
  originalManager: string;
  requesterName: string;
  reason: string;
};

export type FondoDeletionEmailTemplate = {
  subject: string;
  text: string;
  html: string;
};

const deletionLabels: Record<FondoDeletionKind, string> = {
  "cash-opening": "Apertura de Fondo General",
  "sales-fund-closing": "Cierre Fondo Ventas",
  "daily-closing": "Cierre de Fondo General",
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const formatDate = (
  value: string,
  options: Intl.DateTimeFormatOptions = {},
): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.trim() || "No disponible";
  return new Intl.DateTimeFormat("es-CR", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "America/Costa_Rica",
    ...options,
  }).format(date);
};

export const buildFondoDeletionEmailTemplate = (
  context: FondoDeletionEmailContext,
): FondoDeletionEmailTemplate => {
  const requesterName = context.requesterName.trim();
  const reason = context.reason.trim();
  if (!requesterName) {
    throw new Error("Debe seleccionar quién solicitó el borrado");
  }
  if (!reason) {
    throw new Error("Debe indicar un motivo");
  }

  const company = context.company.trim() || "Empresa no identificada";
  const originalManager =
    context.originalManager.trim() || "No disponible";
  const originalDate = formatDate(context.originalDateISO);
  const deletedAt = formatDate(context.deletedAtISO, {
    timeStyle: "medium",
    hourCycle: "h23",
  });
  const label = deletionLabels[context.deletionKind];
  const pastParticiple = context.deletionKind === "cash-opening" ? "eliminada" : "eliminado";
  const subject = `${label} ${pastParticiple} - ${company}`;

  const text = `${label} ${pastParticiple}

Empresa: ${company}
Fecha original: ${originalDate}
Fecha y hora del borrado (Costa Rica): ${deletedAt}
Encargado original: ${originalManager}
Solicitante del borrado: ${requesterName}
Motivo: ${reason}

Este es un correo automático generado por Time Master.`;

  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1b1f23;">
      <h2 style="margin-bottom: 12px;">${escapeHtml(label)} ${pastParticiple}</h2>
      <table style="width: 100%; border-collapse: collapse;">
        <tbody>
          <tr><td style="padding: 8px; border: 1px solid #d0d7de; font-weight: 600;">Empresa</td><td style="padding: 8px; border: 1px solid #d0d7de;">${escapeHtml(company)}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #d0d7de; font-weight: 600;">Fecha original</td><td style="padding: 8px; border: 1px solid #d0d7de;">${escapeHtml(originalDate)}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #d0d7de; font-weight: 600;">Fecha y hora del borrado (Costa Rica)</td><td style="padding: 8px; border: 1px solid #d0d7de;">${escapeHtml(deletedAt)}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #d0d7de; font-weight: 600;">Encargado original</td><td style="padding: 8px; border: 1px solid #d0d7de;">${escapeHtml(originalManager)}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #d0d7de; font-weight: 600;">Solicitante del borrado</td><td style="padding: 8px; border: 1px solid #d0d7de;">${escapeHtml(requesterName)}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #d0d7de; font-weight: 600;">Motivo</td><td style="padding: 8px; border: 1px solid #d0d7de; white-space: pre-line;">${escapeHtml(reason)}</td></tr>
        </tbody>
      </table>
      <p style="color: #57606a; font-size: 12px; margin-top: 16px;">Este es un correo automático generado por Time Master.</p>
    </div>
  `;

  return { subject, text, html };
};
