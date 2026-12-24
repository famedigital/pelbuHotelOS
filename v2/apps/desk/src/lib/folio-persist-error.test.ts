import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humanizeFolioPersistError } from "./folio-persist-error";

describe("humanizeFolioPersistError", () => {
  it("turns payment persist codes into a retry instruction", () => {
    assert.equal(
      humanizeFolioPersistError("FO_PAYMENT_PERSIST_FAILED"),
      "Payment did not save — bill is unchanged. Retry Cash / Card / QR.",
    );
  });

  it("leaves unknown desk errors unchanged", () => {
    assert.equal(humanizeFolioPersistError("Stay not found"), "Stay not found");
  });
});
