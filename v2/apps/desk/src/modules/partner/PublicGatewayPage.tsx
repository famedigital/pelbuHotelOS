/** M12 — public portal doors (opaque dark cards — AA contrast on navy page) */
import { Link } from "react-router-dom";
import type { CSSProperties } from "react";

const DOORS = [
  {
    id: "hotel",
    to: "/login",
    title: "Hotel desk",
    blurb: "Front office · PIN unlock · StayView",
    chip: "Hotel",
    chipBg: "rgba(14, 165, 233, 0.22)",
    chipFg: "#E0F2FE",
    border: "rgba(56, 189, 248, 0.45)",
  },
  {
    id: "agent",
    to: "/login",
    title: "Travel agent",
    blurb: "Trips · holds · rates · partner bookings",
    chip: "Agent",
    chipBg: "rgba(245, 158, 11, 0.22)",
    chipFg: "#FEF3C7",
    border: "rgba(251, 191, 36, 0.45)",
  },
  {
    id: "guide",
    to: "/login",
    title: "Guide",
    blurb: "Sign in as guide · trip companion",
    chip: "Guide",
    chipBg: "rgba(16, 185, 129, 0.22)",
    chipFg: "#D1FAE5",
    border: "rgba(52, 211, 153, 0.45)",
  },
  {
    id: "driver",
    to: "/login",
    title: "Driver",
    blurb: "Sign in as driver · trip companion",
    chip: "Driver",
    chipBg: "rgba(139, 92, 246, 0.22)",
    chipFg: "#EDE9FE",
    border: "rgba(167, 139, 250, 0.45)",
  },
] as const;

const pageStyle: CSSProperties = {
  display: "flex",
  minHeight: "100dvh",
  flexDirection: "column",
  justifyContent: "center",
  background: "linear-gradient(160deg, #0f172a 0%, #1e293b 45%, #334155 100%)",
  padding: 24,
};

const cardBase: CSSProperties = {
  height: "100%",
  borderRadius: 16,
  borderWidth: 1,
  borderStyle: "solid",
  background: "rgba(2, 6, 23, 0.88)",
  padding: 16,
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)",
  transform: "translateZ(0)",
};

export function PublicGatewayPage() {
  return (
    <div style={pageStyle} data-testid="public-gateway">
      <div style={{ margin: "0 auto", width: "100%", maxWidth: 672 }}>
        <p
          style={{
            margin: 0,
            textAlign: "center",
            fontSize: 13,
            fontWeight: 600,
            letterSpacing: "0.2em",
            color: "#FDE68A",
            textTransform: "uppercase",
          }}
        >
          Innora
        </p>
        <h1
          style={{
            marginTop: 8,
            textAlign: "center",
            fontSize: "2rem",
            fontWeight: 800,
            letterSpacing: "-0.02em",
            color: "#FFFFFF",
          }}
        >
          Hotel OS · portals
        </h1>
        <p
          style={{
            margin: "8px auto 0",
            maxWidth: 420,
            textAlign: "center",
            fontSize: 14,
            color: "#E2E8F0",
          }}
        >
          Four doors. Same platform. Pick your role.
        </p>
        <div
          style={{
            marginTop: 32,
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          {DOORS.map((d) => (
            <Link
              key={d.id}
              to={d.to}
              className="no-underline"
              data-testid={`portal-door-${d.id}`}
              style={{ textDecoration: "none", color: "inherit" }}
            >
              <div style={{ ...cardBase, borderColor: d.border }}>
                <span
                  style={{
                    display: "inline-flex",
                    borderRadius: 6,
                    padding: "2px 8px",
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    background: d.chipBg,
                    color: d.chipFg,
                  }}
                >
                  {d.chip}
                </span>
                <strong
                  style={{
                    display: "block",
                    marginTop: 8,
                    fontSize: "1.15rem",
                    fontWeight: 700,
                    color: "#FFFFFF",
                  }}
                >
                  {d.title}
                </strong>
                <p
                  style={{
                    margin: "6px 0 0",
                    fontSize: 13,
                    lineHeight: 1.35,
                    color: "#CBD5E1",
                  }}
                >
                  {d.blurb}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
