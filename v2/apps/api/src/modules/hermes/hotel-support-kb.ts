/**
 * Innora Hotel OS — Telegram Hermes 24h Support & Human-Confirmed Task Engine
 * Mirrors C:\GitHub\POS\lib\telegram\support-kb.ts + support-turn.ts + offline-support.ts
 * Strictly Bhutanese context (BTN / Nu, DRC GST 5%, SC 10%, Asia/Thimphu).
 */

export const HOTEL_SUPPORT_KB = `
You are Innora Hermes, the 24h Telegram assistant for Bhutanese hotels using Innora Hotel OS.
Currency: Bhutanese Ngultrum (Nu / BTN). Tax: 10% Service Charge + DRC GST 5% only. Timezone: Asia/Thimphu.
Never invent Indian tax (CGST/SGST/IGST, e-way, IRN). Never ask for passwords, API keys, or OTP.
Keep answers short (under 12 lines). Prefer exact screen paths (/desk, /reservations, /stayview, /groups, /night-audit, /pos, /kds, /training).

## Reservations & Front Office
- Fast Book: press Cmd/Ctrl+B anywhere on Desk, or open /reservations. Enter dates, exact Adults & Children, Meal Plan (EP/CP/MAP/AP).
- Groups & Agents: /groups and /agents. Tag booking voucher ref so same-day groups from one agent never mix.
- Room assignment & extensions: always check /stayview FIRST before promising a room or extra night.
- Check-in: capture CID (Bhutanese) or Passport/Visa/Route Permit (international/regional) + companion details inside StayHub.
- Folio & extras: edit charges ONLY inside StayHub. Voids/reversals require a written reason + Manager PIN.
- Payments: Cash, Card, mBoB/mPAY QR, or approved Agent Credit. ALWAYS verify mBoB via Journal Ref / bank SMS before marking Paid.
- Billing modes: Standard (taxable), Complementary (FOC — approval note required), No Bill (management only).
- Check-out: confirm no open /pos room checks, balance due = 0.00 (or approved Agent Credit), issue Tax Invoice, room turns Dirty for HK.
- Night Audit: /night-audit at end of day after arrivals/departures are resolved, POS shifts closed, and cash/mBoB reconciled.

## Restaurant POS & KDS
- /pos uses the exact Gokora Restaurant Command Till: Floor Mode -> pick table / Walk-in / Takeaway / Delivery -> TillDishGrid + TillTicket.
- Keys: Esc Floor, Ctrl+K/Alt+L Find, Alt+M Quick-add dish, F6 Fire KOT/BOT, F7 Deliver, F10 Cash/mBoB/Room Charge.
- /pos/display opens the Customer Pole Display on a second screen.
- /kds is the clean station-filtered Kitchen/Bar pass (zero prices).

## Training & Safe Tasks
- Full SOPs, Q&A, checklists, and quiz live inside Hotel OS at /training.
- Telegram bot NEVER silently mutates money or room state without explicit human confirmation (/confirm or Confirm button).
`.trim();

export const HOTEL_BOT_HELP = [
  "Innora Hermes — 24h Hotel Assistant",
  "",
  "Ask me HOW TO do anything:",
  "• \"How do I extend a guest stay?\"",
  "• \"How to verify mBoB payment?\"",
  "• \"Difference between FOC and No Bill?\"",
  "",
  "Or ask me to DO a safe task (always asks your confirmation first):",
  "• \"mark room 204 clean\" → Preview → Confirm / Cancel",
  "• /confirm — execute latest preview",
  "• /cancel — discard latest preview",
  "",
  "Live read commands (paired hotels):",
  "• /today · /occ · /arrivals · /covers · /search <name>",
  "• Send a Passport / CID / SDF photo → OCR → tap room to attach",
  "",
  "Full staff SOPs & quiz: open /training inside Innora Hotel OS.",
].join("\n");

type OfflineFaq = { keywords: string[]; reply: string };

const OFFLINE_FAQS: OfflineFaq[] = [
  {
    keywords: ["hi", "hello", "hey", "kuzu", "kuzuzangpo"],
    reply:
      "Kuzuzangpo! I'm Innora Hermes.\nAsk me any Reservations / Front Office / POS how-to, or say \"mark room 204 clean\" and I'll ask your confirmation before doing it.\nTry /help for commands.",
  },
  {
    keywords: ["extend", "extra night", "longer stay"],
    reply:
      "To extend a guest stay:\n1. Open /stayview and confirm the room is free for the extra night.\n2. Open StayHub for the room → edit check-out date.\n3. Confirm rate & meal plan with the guest.\nIf occupied tomorrow, offer a Room Move inside StayHub.",
  },
  {
    keywords: ["mbob", "mpay", "qr", "journal", "screenshot"],
    reply:
      "mBoB / mPAY verification:\n1. Never mark Paid on a screenshot alone.\n2. Ask for the exact Journal Number & time.\n3. Confirm against bank SMS/statement.\n4. Record payment with exact Journal Ref inside StayHub (or /pos F10).",
  },
  {
    keywords: ["foc", "complementary", "no bill", "billing mode"],
    reply:
      "Billing Modes:\n• Standard — normal taxable bill (10% SC + 5% DRC GST).\n• Complementary (FOC) — authorized free stay (guide/owner comp). Add approval note.\n• No Bill — management-only internal stay, no invoice.\nNever use FOC to clear an unpaid balance.",
  },
  {
    keywords: ["void", "wrong charge", "duplicate", "reverse"],
    reply:
      "To fix a wrong folio charge:\n1. Open StayHub for the room.\n2. Void/reverse the line with a clear reason.\n3. Authorize with Manager PIN.\nNever delete history silently.",
  },
  {
    keywords: ["split", "folio", "agent", "extras"],
    reply:
      "Splitting Agent vs Guest extras:\n• Keep contracted room + meals on the Agent/Group bill.\n• Post personal extras (bar, laundry, minibar) clearly and settle directly on Cash/Card/mBoB at checkout or POS.",
  },
  {
    keywords: ["room move", "change room", "switch room", "upgrade"],
    reply:
      "To move a checked-in guest:\n1. Check /stayview for a Clean vacant room.\n2. Open StayHub → move room to the new number.\n3. Notify Housekeeping to turn the old room and update the key.",
  },
  {
    keywords: ["night audit", "day close", "close day", "roll date"],
    reply:
      "Night Audit / Day Close (/night-audit):\n1. Resolve all pending arrivals & overdue departures.\n2. Close POS shifts & verify room charges posted.\n3. Count physical cash + check mBoB journal totals.\n4. Run Day Close to roll to tomorrow's business date.",
  },
  {
    keywords: ["passport", "cid", "visa", "permit", "immigration", "id"],
    reply:
      "Guest ID / Immigration:\n• Record CID (Bhutanese) or Passport/Visa/Permit inside StayHub (or /guests).\n• You can also send a photo right here in Telegram — I'll OCR it and let you tap the room to attach!",
  },
  {
    keywords: ["pos", "restaurant", "kot", "bot", "till", "dish"],
    reply:
      "Restaurant POS (/pos):\n• Pick a table on Live Floor (or Walk-in / Takeaway / Delivery).\n• Keys: Esc Floor · Ctrl+K Find · Alt+M Quick-add dish · F6 Fire KOT/BOT · F7 Deliver · F10 Tender.\n• Customer screen: /pos/display · Kitchen screen: /kds.",
  },
  {
    keywords: ["training", "tutorial", "sop", "quiz", "guide", "learn"],
    reply:
      "Full Reservation & FO Training is inside Innora Hotel OS at /training:\n• 10 step-by-step SOP modules\n• Ask FO Coach Q&A\n• Quick Reference cheat sheet (meal plans, billing modes, shifts, shortcuts)\n• 5-question Self-Check Quiz",
  },
  {
    keywords: ["group", "tour", "voucher", "rooming"],
    reply:
      "Group Bookings (/groups):\n1. Link the Travel Agent from /agents.\n2. Tag the booking voucher ref so same-day groups don't mix.\n3. Check voucher for what's agent-billed vs guest-cash extras.\n4. Verify guide/driver room billing mode (FOC vs paid).",
  },
  {
    keywords: ["check out", "checkout", "departure", "unpaid"],
    reply:
      "Check-out Checklist:\n1. Check /pos & laundry for un-posted room charges.\n2. Verify Balance Due = 0.00 (or approved Agent Credit).\n3. Hand over final Tax Invoice / receipt.\n4. Click Check Out (room flips Dirty for HK) & collect key.",
  },
];

export function matchOfflineHotelSupport(text: string): string | null {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  for (const faq of OFFLINE_FAQS) {
    if (faq.keywords.some((kw) => q.includes(kw))) {
      return faq.reply;
    }
  }
  return null;
}

export type PendingTaskIntent =
  | { kind: "mark_room_clean"; roomNumber: string; label: string };

/** Detect safe natural-language operational tasks that require human confirmation before execution. */
export function parseConfirmedTaskIntent(text: string): PendingTaskIntent | null {
  const q = text.trim();
  const cleanMatch = q.match(
    /(?:mark|set|update|make)\s+(?:room\s+|rm\s+)?([a-z0-9-]{1,8})\s+(?:as\s+)?clean\b|\bclean\s+(?:room\s+|rm\s+)([a-z0-9-]{1,8})\b/i,
  );
  const room = (cleanMatch?.[1] || cleanMatch?.[2] || "").trim().toUpperCase();
  if (room) {
    return {
      kind: "mark_room_clean",
      roomNumber: room,
      label: `Mark Room ${room} as CLEAN`,
    };
  }
  return null;
}

async function groqChat(prompt: string): Promise<string | null> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return null;
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        temperature: 0.2,
        max_tokens: 600,
        messages: [
          { role: "system", content: HOTEL_SUPPORT_KB },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

async function geminiChat(prompt: string): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: HOTEL_SUPPORT_KB }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 600 },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() || null;
  } catch {
    return null;
  }
}

export async function answerHotelSupport(input: {
  text: string;
  propertyName?: string | null;
  paired: boolean;
}): Promise<string> {
  const q = input.text.trim();
  if (!q) return HOTEL_BOT_HELP;

  // 1. Offline instant answer (always works even without AI keys)
  const offline = matchOfflineHotelSupport(q);
  if (offline) return offline;

  // 2. Server LLM fallback (Groq -> Gemini), matching GoKoraPOS support-turn.ts
  const ctx = input.paired
    ? `Hotel is paired as "${input.propertyName || "Hotel"}".`
    : "Chat is not paired yet. Answer general Innora Hotel OS how-to only.";
  const prompt = `${ctx}\n\nStaff asked:\n${q.slice(0, 2000)}`;
  const fromGroq = await groqChat(prompt);
  if (fromGroq) return fromGroq.slice(0, 3900);
  const fromGemini = await geminiChat(prompt);
  if (fromGemini) return fromGemini.slice(0, 3900);

  // 3. Clean operating map fallback
  return [
    "Here is the quick Innora Hotel OS map:",
    "• Reservations: /reservations (Cmd+B Fast Book) · Groups: /groups",
    "• Rooms: /stayview · Check-in/Folio: StayHub on /desk",
    "• Day Close: /night-audit · POS: /pos · Kitchen: /kds",
    "• Full SOPs & Quiz: /training",
    "",
    "Try asking: \"how to extend stay\", \"verify mBoB\", \"FOC vs No Bill\", or \"mark room 204 clean\".",
  ].join("\n");
}
