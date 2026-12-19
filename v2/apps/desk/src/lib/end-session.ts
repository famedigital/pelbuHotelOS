/** Enterprise session teardown — clear every exclusive auth surface. */
import { clearHotelGate, clearPortalSession } from "./auth-session";
import { clearDeskSession } from "./desk-session";

export type SessionEndKind = "hotel" | "staff" | "portal";

export function endSession(kind: SessionEndKind): void {
  if (kind === "staff") {
    clearDeskSession();
    try {
      localStorage.removeItem("hos_desk_role");
    } catch {
      /* ignore */
    }
    return;
  }
  if (kind === "portal") {
    clearPortalSession();
    return;
  }
  clearDeskSession();
  clearPortalSession();
  clearHotelGate();
  try {
    localStorage.removeItem("hos_desk_role");
  } catch {
    /* ignore */
  }
}

export function sessionEndCopy(kind: SessionEndKind): {
  title: string;
  body: string;
  confirm: string;
} {
  if (kind === "staff") {
    return {
      title: "Switch staff?",
      body: "This unlocks the PIN pad. The hotel stays signed in.",
      confirm: "Switch staff",
    };
  }
  if (kind === "portal") {
    return {
      title: "Sign out?",
      body: "You will leave this portal. Unsaved draft work on this device may be lost.",
      confirm: "Sign out",
    };
  }
  return {
    title: "Log out of hotel?",
    body: "Ends the desk session for this browser. Staff must sign in and unlock with PIN again.",
    confirm: "Log out",
  };
}
