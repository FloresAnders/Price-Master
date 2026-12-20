"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Server } from "lucide-react";
import { getAuthoritativeNow } from "@/utils/serverTime";

const timeFormatter = new Intl.DateTimeFormat("es-CR", {
  timeZone: "America/Costa_Rica",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
});

type ClockReference = {
  serverTimeMs: number;
  monotonicTimeMs: number;
};

export default function ServerClock() {
  const referenceRef = useRef<ClockReference | null>(null);
  const requestIdRef = useRef(0);
  const timeNodeRef = useRef<HTMLTimeElement | null>(null);
  const [serverTime, setServerTime] = useState<Date | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );

  const synchronize = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setStatus("loading");

    try {
      const authoritativeTime = await getAuthoritativeNow();
      if (requestId !== requestIdRef.current) return;

      referenceRef.current = {
        serverTimeMs: authoritativeTime.getTime(),
        monotonicTimeMs: performance.now(),
      };
      setServerTime(authoritativeTime);
      setStatus("ready");
      if (timeNodeRef.current) {
        timeNodeRef.current.textContent = timeFormatter.format(authoritativeTime);
        timeNodeRef.current.dateTime = authoritativeTime.toISOString();
      }
    } catch {
      if (requestId !== requestIdRef.current) return;
      referenceRef.current = null;
      setServerTime(null);
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void synchronize();

    // Update only the time node text so the host page does not re-render every second.
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      const reference = referenceRef.current;
      const node = timeNodeRef.current;
      if (!reference || !node) return;

      const elapsedMs = Math.max(0, performance.now() - reference.monotonicTimeMs);
      const current = new Date(reference.serverTimeMs + elapsedMs);
      node.textContent = timeFormatter.format(current);
      node.dateTime = current.toISOString();
    }, 1_000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void synchronize();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      requestIdRef.current += 1;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [synchronize]);

  return (
    <div
      className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-black/5 px-3 py-1.5 text-[var(--muted-foreground)] shadow-sm dark:border-white/15 dark:bg-white/[0.07]"
      aria-label="Hora actual del servidor"
    >
      <Server className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
      <span className="text-[11px] leading-none opacity-80">
        Hora del servidor
      </span>
      <span className="leading-none">
        {status === "ready" && serverTime ? (
          <time
            ref={timeNodeRef}
            className="font-mono text-xs tabular-nums text-[var(--foreground)]"
            dateTime={serverTime.toISOString()}
          >
            {timeFormatter.format(serverTime)}
          </time>
        ) : (
          <span className="text-[10px] text-[var(--muted-foreground)]">
            {status === "error" ? "Hora no disponible" : "Sincronizando..."}
          </span>
        )}
      </span>
    </div>
  );
}
