import { Wine } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge, ModuleFrame, MorphTabs } from "@hos-v2/ui";
import { fetchBarBoard, fetchCountCurrent, type BarStaff, type CountItem } from "../../lib/bar-stock-api";
import { BarBoard } from "./BarBoard";
import { BarCountPanel } from "./BarCountPanel";
import { BarIssuePanel } from "./BarIssuePanel";
import { BarVariancePanel } from "./BarVariancePanel";

type Tab = "board" | "count" | "issue" | "owner";

/**
 * Bar stock control: live bottles, blind shift counts, logged issues, owner variance.
 * Managers (stock.write) get the board and owner view; bartenders get count + issue.
 */
export function BarStockPage() {
  const [params, setParams] = useSearchParams();
  const [canManage, setCanManage] = useState(true);
  const initial = (params.get("tab") as Tab | null) ?? "board";
  const [tab, setTabState] = useState<Tab>(initial);
  const [issueSku, setIssueSku] = useState<string | null>(params.get("sku"));
  const [items, setItems] = useState<CountItem[]>([]);
  const [staff, setStaff] = useState<BarStaff[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const setTab = useCallback(
    (t: Tab) => {
      setTabState(t);
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.set("tab", t);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const loadLists = useCallback(async () => {
    const res = await fetchCountCurrent();
    if (!res.ok) {
      setListError(res.error);
      return;
    }
    setListError(null);
    setItems(res.data.items);
    setStaff(res.data.staff);
  }, []);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const forbidden = useCallback(() => {
    setCanManage(false);
    setTabState((t) => (t === "board" || t === "owner" ? "count" : t));
  }, []);

  useEffect(() => {
    let alive = true;
    void fetchBarBoard({ limit: 1 }).then((res) => {
      if (alive && !res.ok && res.code === "FORBIDDEN") forbidden();
    });
    return () => {
      alive = false;
    };
  }, [forbidden]);

  const bump = useCallback(() => setRefreshKey((k) => k + 1), []);

  const tabs: Array<{ id: Tab; label: string }> = canManage
    ? [
        { id: "board", label: "Board" },
        { id: "count", label: "Shift count" },
        { id: "issue", label: "Log issue" },
        { id: "owner", label: "Owner view" },
      ]
    : [
        { id: "count", label: "Shift count" },
        { id: "issue", label: "Log issue" },
      ];

  return (
    <ModuleFrame
      title="Bar stock"
      description="Every bottle · live pegs left · blind shift counts · who was on when it went missing"
      fill
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4" data-testid="bar-stock-page">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Wine className="size-5 text-[var(--hos-brass)]" aria-hidden />
              <h1 className="m-0 text-2xl font-bold tracking-tight text-[var(--hos-ink)]">Bar stock</h1>
              <Badge tone="teal">Server ledger</Badge>
            </div>
            <p className="m-0 mt-0.5 text-xs text-[var(--hos-ink-3)]">
              Expected = opening + received − sold − logged. Anything else is variance on the shift that counted it.
            </p>
          </div>
          <MorphTabs glowId="barStockTab" value={tab} onChange={setTab} items={tabs} />
        </div>

        {listError ? <p className="m-0 text-xs font-semibold text-[var(--hos-ruby)]">{listError}</p> : null}

        {tab === "board" && canManage ? (
          <BarBoard
            refreshKey={refreshKey}
            onForbidden={forbidden}
            onLogIssue={(skuId) => {
              setIssueSku(skuId);
              setTab("issue");
            }}
          />
        ) : null}
        {tab === "count" ? (
          <BarCountPanel
            canManage={canManage}
            onChanged={() => {
              bump();
              void loadLists();
            }}
          />
        ) : null}
        {tab === "issue" ? (
          <div className="max-w-2xl rounded-2xl border border-[var(--hos-line)] bg-[var(--hos-cell)] p-4">
            <BarIssuePanel
              key={issueSku ?? "none"}
              items={items}
              staff={staff}
              initialSkuId={issueSku}
              onDone={bump}
            />
          </div>
        ) : null}
        {tab === "owner" && canManage ? <BarVariancePanel onForbidden={forbidden} /> : null}
      </div>
    </ModuleFrame>
  );
}
