import type { PasskeyRecord, PublicPasskey } from "@/lib/passkeys/types";

export const toPublicPasskey = (passkey: PasskeyRecord): PublicPasskey => ({
  id: passkey.credentialIdHash,
  label: passkey.label,
  deviceType: passkey.deviceType,
  backedUp: passkey.backedUp,
  createdAt: passkey.createdAt,
  lastUsedAt: passkey.lastUsedAt,
  revokedAt: passkey.revokedAt,
});
