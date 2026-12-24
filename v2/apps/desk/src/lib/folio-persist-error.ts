/** Desk-facing copy for folio persist codes. Raw codes stay in API/DB logs. */
export function humanizeFolioPersistError(error: string): string {
  if (error === "FO_PAYMENT_PERSIST_FAILED") {
    return "Payment did not save — bill is unchanged. Retry Cash / Card / QR.";
  }
  if (error === "FO_CHARGE_PERSIST_FAILED") {
    return "Charge did not save — folio is unchanged. Retry the post.";
  }
  if (error === "FO_VOID_PERSIST_FAILED") {
    return "Void did not save — original line is unchanged. Retry the void.";
  }
  return error;
}
