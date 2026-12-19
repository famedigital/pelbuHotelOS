import { expandTripCalendarDays } from "../trips.js";
import {
  PLATFORM_TRIP_TEMPLATES,
  type TripTemplateSeed,
  type TripTemplateStaySeed,
} from "./solo-road-template.js";

export type AppliedTemplateDay = {
  dayIndex: number;
  date: string;
  title: string;
  narrative: string;
  overnightDzongkhag: string;
  move: string;
  sights: string[];
  meals: string;
};

export type AppliedTemplateStayPlan = {
  city: string;
  nights: number;
  name: string;
  catalogHint?: string;
  checkIn: string;
  checkOut: string;
};

export type AppliedTemplateBudgetLine = {
  kind: "guide" | "vehicle" | "hotel" | "entry" | "sdf" | "agency" | "other";
  label: string;
  qty: number;
  unitChh: number;
  amountChh: number;
  isClientVisible: boolean;
  sortOrder: number;
};

export type AppliedTemplateResult = {
  template: TripTemplateSeed;
  endDate: string;
  vehicleLabel: string;
  entryGateway: string;
  landSellChh: number;
  sdfSellChh: number;
  days: AppliedTemplateDay[];
  stayPlans: AppliedTemplateStayPlan[];
  budgetLines: AppliedTemplateBudgetLine[];
};

function findTemplate(templateIdOrSlug: string): TripTemplateSeed | null {
  const key = templateIdOrSlug.trim().toLowerCase();
  return (
    PLATFORM_TRIP_TEMPLATES.find(
      (t) => t.id === templateIdOrSlug || t.slug === key || t.id.toLowerCase() === key,
    ) ?? null
  );
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function stayPlansFromTemplate(
  stays: TripTemplateStaySeed[],
  startDate: string,
): AppliedTemplateStayPlan[] {
  let cursor = startDate;
  const plans: AppliedTemplateStayPlan[] = [];
  for (const s of stays) {
    const checkIn = cursor;
    const checkOut = addDaysIso(checkIn, s.nights);
    plans.push({
      city: s.city,
      nights: s.nights,
      name: s.name,
      catalogHint: s.catalogHint,
      checkIn,
      checkOut,
    });
    cursor = checkOut;
  }
  return plans;
}

function budgetFromInternal(t: TripTemplateSeed): AppliedTemplateBudgetLine[] {
  const c = t.internalCost;
  const fx = c.fxNuPerUsd;
  const lines: AppliedTemplateBudgetLine[] = [
    {
      kind: "guide",
      label: "Guide",
      qty: c.guideDays,
      unitChh: c.guideNuPerDay * 100,
      amountChh: c.guideDays * c.guideNuPerDay * 100,
      isClientVisible: false,
      sortOrder: 10,
    },
    {
      kind: "vehicle",
      label: "Vehicle",
      qty: c.carDays,
      unitChh: c.carNuPerDay * 100,
      amountChh: c.carDays * c.carNuPerDay * 100,
      isClientVisible: false,
      sortOrder: 20,
    },
    {
      kind: "hotel",
      label: "Hotels (MAP estimate)",
      qty: c.hotelNights,
      unitChh: c.hotelNuPerNightMap * 100,
      amountChh: c.hotelNights * c.hotelNuPerNightMap * 100,
      isClientVisible: false,
      sortOrder: 30,
    },
    {
      kind: "entry",
      label: "Entry fees",
      qty: 1,
      unitChh: c.entriesNu * 100,
      amountChh: c.entriesNu * 100,
      isClientVisible: false,
      sortOrder: 40,
    },
    {
      kind: "agency",
      label: "Agency day fee",
      qty: t.dayCount,
      unitChh: c.agencyUsdPerDay * fx * 100,
      amountChh: t.dayCount * c.agencyUsdPerDay * fx * 100,
      isClientVisible: false,
      sortOrder: 50,
    },
    {
      kind: "sdf",
      label: "SDF (guest-visible)",
      qty: c.hotelNights,
      unitChh: c.sdfUsdPerNight * fx * 100,
      amountChh: c.hotelNights * c.sdfUsdPerNight * fx * 100,
      isClientVisible: true,
      sortOrder: 60,
    },
  ];
  return lines;
}

/** Expand a platform template onto a concrete start date (pure). */
export function applyTripTemplate(
  templateIdOrSlug: string,
  startDate: string,
): AppliedTemplateResult {
  const template = findTemplate(templateIdOrSlug);
  if (!template) {
    throw new Error("TEMPLATE_NOT_FOUND");
  }
  const calendar = expandTripCalendarDays(startDate, template.dayCount);
  if (calendar.length !== template.days.length) {
    throw new Error("TEMPLATE_DAY_MISMATCH");
  }

  const fx = template.internalCost.fxNuPerUsd;
  const landSellChh = Math.round(template.guestPrice.landUsd * fx * 100);
  const sdfSellChh = Math.round(template.guestPrice.sdfUsd * fx * 100);

  const days: AppliedTemplateDay[] = template.days.map((d, i) => {
    const cal = calendar[i]!;
    return {
      dayIndex: cal.dayIndex,
      date: cal.date,
      title: d.move,
      narrative: d.journal,
      overnightDzongkhag: d.overnightDzongkhag,
      move: d.move,
      sights: d.sights
        ? d.sights
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
      meals: template.meals,
    };
  });

  return {
    template,
    endDate: calendar[calendar.length - 1]!.date,
    vehicleLabel: template.vehicle,
    entryGateway: template.entry,
    landSellChh,
    sdfSellChh,
    days,
    stayPlans: stayPlansFromTemplate(template.stays, startDate),
    budgetLines: budgetFromInternal(template),
  };
}

export function listPlatformTripTemplates(): Array<{
  id: string;
  slug: string;
  name: string;
  subtype: string;
  dayCount: number;
  route: string;
}> {
  return PLATFORM_TRIP_TEMPLATES.map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    subtype: t.subtype,
    dayCount: t.dayCount,
    route: t.route,
  }));
}
