const DEFAULT_RETRY_DELAYS_MS = [1_000, 5_000, 15_000, 60_000] as const;

type TimerHandle = unknown;

interface SinpeRealtimeReconnectOptions {
  connect: () => Promise<void>;
  retryDelaysMs?: readonly number[];
  setTimeoutFn?: (callback: () => void, delay: number) => TimerHandle;
  clearTimeoutFn?: (handle: TimerHandle) => void;
  onConnectError?: (error: unknown) => void;
}

export function shouldReconnectSinpeListener(code: string | undefined) {
  return code === "permission-denied" || code === "unauthenticated";
}

export function shouldRetrySinpeConnectError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const retryable = (error as { retryable?: unknown }).retryable;
  if (typeof retryable === "boolean") return retryable;

  const code = (error as { code?: unknown }).code;
  return (
    code === "auth/network-request-failed" ||
    code === "auth/internal-error" ||
    code === "unavailable" ||
    code === "deadline-exceeded"
  );
}

export function createSinpeRealtimeReconnectController({
  connect,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  setTimeoutFn = (callback, delay) => setTimeout(callback, delay),
  clearTimeoutFn = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  onConnectError,
}: SinpeRealtimeReconnectOptions) {
  const delays = retryDelaysMs.length
    ? retryDelaysMs
    : DEFAULT_RETRY_DELAYS_MS;
  let stopped = false;
  let retryIndex = 0;
  let retryTimer: TimerHandle | null = null;
  let connectInFlight: Promise<void> | null = null;

  const clearRetryTimer = () => {
    if (retryTimer === null) return;
    clearTimeoutFn(retryTimer);
    retryTimer = null;
  };

  const scheduleRetry = () => {
    if (stopped || retryTimer !== null) return;
    const delay = delays[Math.min(retryIndex, delays.length - 1)]!;
    retryIndex += 1;
    retryTimer = setTimeoutFn(() => {
      retryTimer = null;
      void start();
    }, delay);
  };

  const start = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (connectInFlight) return connectInFlight;

    connectInFlight = connect()
      .catch((error) => {
        onConnectError?.(error);
        if (shouldRetrySinpeConnectError(error)) {
          scheduleRetry();
        }
      })
      .finally(() => {
        connectInFlight = null;
      });
    return connectInFlight;
  };

  const reconnectNow = () => {
    clearRetryTimer();
    retryIndex = 0;
    return start();
  };

  const markHealthy = () => {
    retryIndex = 0;
  };

  const stop = () => {
    stopped = true;
    clearRetryTimer();
  };

  return { markHealthy, reconnectNow, scheduleRetry, start, stop };
}
