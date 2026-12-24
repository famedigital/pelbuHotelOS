import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deskModuleAllowed,
  homeRouteForDeskRole,
  resolveDeskHomeRoute,
  simpleRailItems,
} from "./desk-homes.js";

describe("desk homes", () => {
  it("routes FO and F&B to dept homes", () => {
    assert.equal(homeRouteForDeskRole("fo_agent"), "/desk");
    assert.equal(homeRouteForDeskRole("cashier"), "/pos");
    assert.equal(homeRouteForDeskRole("chef"), "/kds");
    assert.equal(homeRouteForDeskRole("reservations"), "/reservations");
    assert.equal(homeRouteForDeskRole("hk_supervisor"), "/housekeeping");
    assert.equal(homeRouteForDeskRole("gm"), "/desk");
    assert.equal(homeRouteForDeskRole("owner"), "/owner");
    assert.equal(homeRouteForDeskRole("night_auditor"), "/night-audit");
  });

  it("keeps Simple rail short for FO and waiter", () => {
    assert.deepEqual([...simpleRailItems("fo_agent")], ["desk", "stayview", "guests", "print"]);
    assert.deepEqual(
      [...simpleRailItems("cashier")],
      ["pos", "menu", "stock", "stock-add", "new-spirit", "bar-stock"],
    );
    assert.ok(simpleRailItems("fo_manager").includes("night-audit"));
    assert.ok(simpleRailItems("owner").includes("sales"));
    assert.ok(simpleRailItems("gm").includes("sales"));
    assert.ok(!simpleRailItems("cashier").includes("sales"));
  });

  it("gives Property Admin all modules via * sentinel", () => {
    assert.equal(homeRouteForDeskRole("admin"), "/desk");
    assert.deepEqual([...simpleRailItems("admin")], ["*"]);
    assert.deepEqual([...simpleRailItems("property_admin")], ["*"]);
  });

  it("keeps the Owner dashboard owner-only and Super-admin platform-only", () => {
    assert.equal(deskModuleAllowed("owner", "owner", { platformAdmin: false }), true);
    assert.equal(deskModuleAllowed("owner", "Owner", { platformAdmin: false }), true);
    for (const role of ["gm", "admin", "property_admin", "fo_agent", "cashier", null]) {
      assert.equal(deskModuleAllowed("owner", role, { platformAdmin: false }), false, String(role));
    }
    assert.equal(deskModuleAllowed("superadmin", "owner", { platformAdmin: false }), false);
    assert.equal(deskModuleAllowed("superadmin", "admin", { platformAdmin: true }), true);
    assert.equal(deskModuleAllowed("desk", "fo_agent", { platformAdmin: false }), true);
    assert.ok(!simpleRailItems("gm").includes("owner"));
  });

  it("resolveDeskHomeRoute prefers role, then DEPT code, then DB home", () => {
    assert.equal(
      resolveDeskHomeRoute({ deskRole: "fnb", homeRoute: "/desk" }),
      "/pos",
    );
    assert.equal(
      resolveDeskHomeRoute({
        deskRole: "mystery",
        employeeCode: "DEPT-HK",
        homeRoute: "/desk",
      }),
      "/housekeeping",
    );
    assert.equal(
      resolveDeskHomeRoute({
        deskRole: null,
        homeRoute: "/reservations",
      }),
      "/reservations",
    );
    assert.equal(
      resolveDeskHomeRoute({ deskRole: "owner" }),
      "/owner",
    );
  });
});
