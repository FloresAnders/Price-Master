"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CASH_COUNTER_SNAPSHOT_EVENT,
  getOrCreateCashCounterSnapshot,
  type CashCounterSnapshot,
} from "@/services/cashCounterDb";
import { resolveFondoGeneralCounterLoad } from "../../utils/closing/dailyClosingCounterLoad";

type FondoCounterOptions = {
  open: boolean;
  currentBalanceCRC: number;
  currentBalanceUSD: number;
  setCrcCounts: (counts: Record<number, string>) => void;
  setUsdCounts: (counts: Record<number, string>) => void;
};

export function useFondoCounterLoad({
  open,
  currentBalanceCRC,
  currentBalanceUSD,
  setCrcCounts,
  setUsdCounts,
}: FondoCounterOptions) {
  const [snapshot, setSnapshot] = useState<CashCounterSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const balances = useMemo(
    () => ({ CRC: currentBalanceCRC, USD: currentBalanceUSD }),
    [currentBalanceCRC, currentBalanceUSD],
  );
  const currency = useMemo(
    () => snapshot && resolveFondoGeneralCounterLoad(snapshot.counters, balances)?.currency,
    [snapshot, balances],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const handleSnapshot = (event: Event) => {
      const updated = (event as CustomEvent<CashCounterSnapshot>).detail;
      if (updated) setSnapshot(updated);
    };

    window.addEventListener(CASH_COUNTER_SNAPSHOT_EVENT, handleSnapshot);
    void getOrCreateCashCounterSnapshot()
      .then((initial) => {
        if (!cancelled) setSnapshot(initial);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      window.removeEventListener(CASH_COUNTER_SNAPSHOT_EVENT, handleSnapshot);
    };
  }, [open]);

  if (!currency) return null;

  const load = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const latest = await getOrCreateCashCounterSnapshot();
      setSnapshot(latest);
      const counter = resolveFondoGeneralCounterLoad(latest.counters, balances);
      if (!counter || counter.currency !== currency) {
        alert("El contador de Fondo General ya no coincide con el saldo.");
        return;
      }
      if (counter.currency === "CRC") {
        setCrcCounts(counter.counts);
      } else {
        setUsdCounts(counter.counts);
      }
    } catch {
      alert("No se pudo cargar el contador de Fondo General.");
    } finally {
      setLoading(false);
    }
  };

  return { currency, loading, load };
}

export function FondoCounterLoadButton({
  loading,
  load,
}: {
  loading: boolean;
  load: () => Promise<void>;
}) {
  return (
    <button
      type="button"
      onClick={() => void load()}
      disabled={loading}
      aria-label="Cargar denominaciones del contador de Fondo General"
      title="Cargar contador de Fondo General"
      className="shrink-0 rounded-md border border-[var(--input-border)] bg-[var(--muted)]/10 px-2 py-1 text-[10px] font-medium text-[var(--muted-foreground)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--muted)]/20 hover:text-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? "Cargando..." : "Cargar contador"}
    </button>
  );
}
