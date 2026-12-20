export const DAILY_CLOSING_MODAL_DRAFT_KEY =
  "fondogeneral-daily-closing-modal-draft";

export const clearDailyClosingModalDraft = () => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DAILY_CLOSING_MODAL_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
};
