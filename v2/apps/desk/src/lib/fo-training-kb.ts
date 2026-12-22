/**
 * Innora Hotel OS — Reservation & Front Office Training Knowledge Base
 * Pure client-side SOPs, step-by-step tutorials, cheat cards, quiz, and Q&A matcher
 * grounded in real Hotel OS v2 screens, workflows, and Bhutan DRC rules.
 */
import { DEFAULT_DEPT_SOP } from "./dept-sop";

export type TrainingTrack = "reservations" | "front_office" | "money" | "audit";

export type TrainingLesson = {
  id: string;
  order: number;
  track: TrainingTrack;
  title: string;
  durationMin: number;
  summary: string;
  route: string;
  routeLabel: string;
  whenToUse: string;
  steps: string[];
  checklist: string[];
  mistakes: string[];
  shortcuts?: string[];
  tags: string[];
};

export type TrainingQa = {
  id: string;
  question: string;
  answer: string;
  steps: string[];
  lessonId: string;
  route: string;
  routeLabel: string;
  keywords: string[];
};

export type TrainingQuizItem = {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
};

export const FO_TRAINING_TRACKS: { id: TrainingTrack | "all"; label: string }[] = [
  { id: "all", label: "All modules" },
  { id: "reservations", label: "Reservations" },
  { id: "front_office", label: "Front Office" },
  { id: "money", label: "Folio & Billing" },
  { id: "audit", label: "Day Close & SOP" },
];

export const FO_TRAINING_LESSONS: TrainingLesson[] = [
  {
    id: "shift-start",
    order: 1,
    track: "front_office",
    title: "Shift Start & Desk Orientation",
    durationMin: 4,
    summary: "Open your shift cleanly, verify the business date, count cashier float, and read the Desk flight deck.",
    route: "/desk",
    routeLabel: "Open Desk",
    whenToUse: "At the start of every Morning, Evening, or Night shift before handling guests.",
    steps: [
      "Sign in with your assigned staff PIN — never share a manager PIN or work under another person's session.",
      "Check the top bar for the active Business Date, current shift indicator, and property name.",
      "Count the physical cashier till float together with the outgoing staff member and sign the handover register.",
      "Scan the KPI ribbon: today's Arrivals (watch for unassigned rooms), Departures, Occupied rooms, and Dirty/Clean room readiness.",
      "Review VIP notes, pending agent emails, expiring holds, and any open guest requests before serving the queue.",
    ],
    checklist: DEFAULT_DEPT_SOP.checklists.fo ?? [],
    mistakes: [
      "Skipping the physical cash count during shift handover.",
      "Checking in guests while the Desk is still on yesterday's business date.",
      "Leaving unassigned arrivals until the guest is already standing at the counter.",
    ],
    shortcuts: ["⌘K / Ctrl+K · Global Search", "⌘B / Ctrl+B · Fast Book", "⌘J / Ctrl+J · Action Dispatcher"],
    tags: ["shift", "handover", "desk", "float", "business date", "orientation", "pin"],
  },
  {
    id: "fit-reservation",
    order: 2,
    track: "reservations",
    title: "Creating Reservations (FIT & Walk-in)",
    durationMin: 6,
    summary: "Book individual guests quickly using Fast Book or the Reservations workspace with accurate pax, meal plan, and rates.",
    route: "/reservations",
    routeLabel: "Open Reservations",
    whenToUse: "When a walk-in arrives, a phone/WhatsApp booking comes in, or an individual guest books directly.",
    steps: [
      "Press ⌘B (or click Fast Book) from any Desk screen, or open /reservations and start a new booking.",
      "Enter exact check-in and check-out dates, Adults, and Children separately — never default silently to 2 adults.",
      "Choose the Meal Plan accurately: EP (Room only), CP (Breakfast), MAP (Breakfast + Dinner), or AP (All meals).",
      "Select the Room Category and confirm live availability before quoting a price.",
      "Enter Guest Name, Phone, Email/Nationality, and any special requests (extra bed, early arrival, allergies, ground floor).",
      "Verify the quoted rate (including 10% Service Charge + 5% DRC GST rules for the property) and save the reservation.",
      "If the guest sends an advance deposit, record it immediately on the folio with the exact mBoB/bank journal reference.",
    ],
    checklist: [
      "Check-in & check-out dates double-checked against the message/voucher",
      "Exact adult and child counts entered",
      "Correct meal plan selected (EP / CP / MAP / AP)",
      "Phone or email saved for confirmation",
      "Special requests noted clearly for HK & Kitchen",
    ],
    mistakes: [
      "Forgetting to record child count or meal plan (breaks kitchen breakfast/dinner counts).",
      "Quoting a net rate as tax-inclusive without checking the tax policy.",
      "Creating duplicate reservations for the same guest instead of editing the existing booking.",
    ],
    shortcuts: ["⌘B · Open Fast Book"],
    tags: ["booking", "reservation", "fit", "walk-in", "fast book", "meal plan", "pax", "adults", "children", "create"],
  },
  {
    id: "groups-agents",
    order: 3,
    track: "reservations",
    title: "Group Bookings & Travel Agents",
    durationMin: 7,
    summary: "Handle tour groups, multiple rooms, rooming lists, agency codes, and credit billing without mixing folios.",
    route: "/groups",
    routeLabel: "Open Groups",
    whenToUse: "For travel-agent series, Bhutan tour groups, corporate blocks, or any booking with 2+ rooms under one party.",
    steps: [
      "Open /groups or link the reservation to the correct Travel Agent from /agents (verify the real agency name and code).",
      "Attach the group reference / booking voucher number in the booking so same-day groups from the same agent stay distinguishable.",
      "Confirm the room count, category mix, meal plan, and arrival/departure dates across every room in the block.",
      "Check who pays what: room + meals billed to Agent Credit / Group Invoice, while personal extras (bar, laundry) stay on guest cash/card unless the voucher says all-inclusive.",
      "Assign rooms together where possible on /stayview and verify guide/driver room needs (FOC vs paid).",
      "Track unpaid agent balances via the Agent Statement and never invent AR on unconfirmed holds with empty folios.",
    ],
    checklist: DEFAULT_DEPT_SOP.checklists.reservations ?? [],
    mistakes: [
      "Mixing two different groups from the same agency without a booking reference tag.",
      "Posting personal bar/laundry extras onto the agent master bill without voucher approval.",
      "Forgetting to verify guide/driver billing mode (FOC vs chargeable).",
    ],
    tags: ["group", "agent", "tour", "voucher", "rooming list", "credit", "agency", "block", "multiple rooms"],
  },
  {
    id: "stayview-assign",
    order: 4,
    track: "reservations",
    title: "Room Assignment & StayView Tape Chart",
    durationMin: 5,
    summary: "Assign rooms cleanly on the tape chart, avoid double-booking, respect OOO/dirty states, and manage extensions.",
    route: "/stayview",
    routeLabel: "Open StayView",
    whenToUse: "Daily for next-day arrival prep, VIP room locking, room moves, and checking date availability visually.",
    steps: [
      "Open /stayview to see every room across the calendar dates.",
      "Assign unassigned arrivals before 12:00 PM using Smart Assign or by picking a clean/vacant room matching the booked category.",
      "Check Housekeeping status before locking a room: never assign an Out-of-Order (OOO) room or a dirty room for an imminent check-in without notifying HK.",
      "To extend or shorten a stay, open the StayHub drawer, edit the departure date, and verify no downstream booking collides on the same room.",
      "Use /floormap for a quick visual scan of current floor occupancy and room status.",
    ],
    checklist: [
      "All today's arrivals have a physical room assigned",
      "Zero overlaps with OOO / blocked rooms",
      "Tomorrow's unassigned lines flagged for evening shift",
      "Priority turnovers communicated to Housekeeping",
    ],
    mistakes: [
      "Moving a guest out of a locked VIP/suite room without checking the guest note.",
      "Extending a stay without checking if the room is already promised to another arrival tomorrow.",
      "Leaving cancelled or no-show holds blocking inventory.",
    ],
    tags: ["stayview", "tape chart", "assign", "room", "smart assign", "extend", "shorten", "ooo", "dirty", "clean", "floormap"],
  },
  {
    id: "checkin-immigration",
    order: 5,
    track: "front_office",
    title: "Check-in Flow & Guest Immigration",
    durationMin: 6,
    summary: "Verify identity, capture passport/permit/CID documents, confirm stay dates & billing, and hand over keys warmly.",
    route: "/desk",
    routeLabel: "Open Desk",
    whenToUse: "Whenever an arriving guest is ready to occupy their room.",
    steps: [
      "Locate the guest on the Desk arrival list (or search with ⌘K) and open their StayHub drawer.",
      "Confirm guest name, departure date, room number, adult/child count, meal plan, and who is settling the bill.",
      "Capture/verify guest ID: CID for Bhutanese guests, Passport/Visa/Route Permit for international or regional guests.",
      "Confirm companion details if more than one adult is staying in the room.",
      "Check that the assigned room is Clean/Inspected. If not, offer luggage hold and alert Housekeeping immediately.",
      "Click Check In, hand over the room key, and brief the guest on breakfast timings, Wi-Fi, and dining hours.",
    ],
    checklist: [
      "Assigned room verified Clean / Ready",
      "Guest ID / Passport / Permit uploaded or recorded",
      "Companion names captured",
      "Departure date & meal plan confirmed aloud with guest",
      "Breakfast time & Wi-Fi shared",
    ],
    mistakes: [
      "Checking in a guest without recording ID/passport/permit details.",
      "Handing over keys to a room still marked Dirty in Housekeeping.",
      "Forgetting to confirm breakfast/meal-plan inclusion with the guest at check-in.",
    ],
    tags: ["check-in", "checkin", "arrival", "passport", "id", "cid", "permit", "immigration", "key", "companion", "vip"],
  },
  {
    id: "stayhub-folio",
    order: 6,
    track: "money",
    title: "StayHub Folio, Extras & Transfers",
    durationMin: 6,
    summary: "Post room charges, laundry, POS F&B bills, voids (with Manager PIN), and keep the guest folio crystal clean.",
    route: "/desk",
    routeLabel: "Open Desk",
    whenToUse: "Anytime a guest buys extras, orders F&B to the room, requests laundry, changes rooms, or corrects a line.",
    steps: [
      "Open the guest's StayHub drawer from Desk, Reservations, or StayView (never edit charges outside StayHub).",
      "To post extras (laundry, minibar, transport, extra bed), pick the right category, enter exact qty & unit price, and write a clear description.",
      "Restaurant / Bar bills posted via POS Room Charge land automatically on the checked-in guest's folio — verify room number before settling in POS.",
      "To correct or void a posted line, enter a clear reason and authorize with the Manager PIN — never delete history silently.",
      "To move a guest to another room, perform a Room Move inside StayHub so folio lines, notes, and occupancy stay intact.",
    ],
    checklist: [
      "Charge posted to the exact checked-in room & guest name",
      "Clear description on every manual folio line (item, qty, date)",
      "Manager PIN + reason recorded for every void/reversal",
      "Guest signed slip retained for POS room charges",
    ],
    mistakes: [
      "Posting a room charge to the wrong room number (always read name + room aloud).",
      "Trying to void a charge without Manager PIN or written reason.",
      "Re-posting a POS bill manually after it already posted automatically to the folio.",
    ],
    tags: ["stayhub", "folio", "charge", "extra", "laundry", "room charge", "void", "refund", "pin", "move room", "transfer", "split"],
  },
  {
    id: "payments-mbob",
    order: 7,
    track: "money",
    title: "Payments, Advances & mBoB Verification",
    durationMin: 5,
    summary: "Collect Cash, Card, mBoB/mPAY QR, or Agent Credit accurately with verifiable journal references.",
    route: "/desk",
    routeLabel: "Open Desk",
    whenToUse: "When taking an advance deposit, interim payment, or final checkout settlement.",
    steps: [
      "Open the guest's StayHub drawer → Payments section and verify the exact Balance Due before taking money.",
      "Select the exact payment mode: Cash, Card, mBoB / mPAY QR, Bank Transfer, or Agent Credit (only for approved agents).",
      "For mBoB / mPAY / Bank Transfer: confirm the transaction actually arrived (check bank SMS/statement) and ALWAYS enter the Journal / Reference number.",
      "For Cash: count bills carefully, confirm change aloud, and place cash directly into the till.",
      "Never mark a payment as Paid while waiting for a screenshot or promise — leave it unpaid until funds are verified.",
    ],
    checklist: [
      "Payment mode matches how money was actually received",
      "mBoB / bank journal reference number typed accurately",
      "Advance receipts issued when deposit is taken",
      "Balance Due updates to 0.00 (or exact remaining balance)",
    ],
    mistakes: [
      "Accepting an unverified payment screenshot without a matching journal number.",
      "Recording an mBoB payment as Cash (breaks end-of-shift cash count and bank reconciliation).",
      "Entering the same journal number twice on two different folios.",
    ],
    tags: ["payment", "mbob", "mpay", "qr", "cash", "card", "journal", "advance", "deposit", "credit", "bank"],
  },
  {
    id: "billing-modes-gst",
    order: 8,
    track: "money",
    title: "Billing Modes, Discounts & DRC Tax Invoice",
    durationMin: 5,
    summary: "Understand Standard vs Complementary (FOC) vs No Bill, DRC GST 5% / SC 10%, and fiscal invoice rules.",
    route: "/reports",
    routeLabel: "Open Reports",
    whenToUse: "When issuing final guest bills, handling owner/VIP comps, or answering tax questions.",
    steps: [
      "Billing Mode defaults to Standard (normal taxable guest bill).",
      "Use Complementary (FOC) ONLY for authorized complimentary stays/rooms (e.g., guide FOC or approved owner comp) — keep a note explaining who approved it.",
      "Use No Bill ONLY when expressly authorized by management for non-invoiced internal stays.",
      "Double-check the difference between a Working Folio (internal running balance) and a Fiscal Tax Invoice (numbered DRC GST invoice — never duplicate or alter after issue).",
      "Before printing/emailing a Tax Invoice, verify guest/company name, TPN (if B2B), nights, meal plan, and exact SC/GST breakdown.",
    ],
    checklist: [
      "Correct billing mode confirmed (Standard / FOC / No Bill)",
      "Company name & TPN verified for B2B tax invoices",
      "Approval note attached for any discount or FOC",
      "Fiscal invoice issued once (no duplicate invoicing)",
    ],
    mistakes: [
      "Marking a normal unpaid guest as FOC just to clear the checkout list.",
      "Confusing a working folio print with an official numbered tax invoice.",
      "Applying unapproved discounts without Manager PIN / reason.",
    ],
    tags: ["gst", "drc", "tax invoice", "invoice", "foc", "complementary", "no bill", "standard", "discount", "tpn", "working folio", "sc"],
  },
  {
    id: "checkout-gate",
    order: 9,
    track: "front_office",
    title: "Check-out & Zero-Balance Gate",
    durationMin: 5,
    summary: "Audit the folio, clear POS/laundry charges, collect the final balance, issue invoice, and trigger room turnover.",
    route: "/desk",
    routeLabel: "Open Desk",
    whenToUse: "When a guest or group is departing.",
    steps: [
      "Open the departing guest's StayHub drawer and ask if they used minibar, restaurant, bar, or laundry today.",
      "Check `/pos` or ask F&B if there are any open/un-posted checks for that room number.",
      "Verify the Balance Due: collect payment (Cash / Card / mBoB with journal ref) or verify approved Agent Credit routing.",
      "Issue and hand over the final receipt / Tax Invoice (print or share).",
      "Click Check Out — the room automatically turns Dirty for Housekeeping to prepare for the next arrival.",
      "Collect the room key and wish the guest a safe onward journey.",
    ],
    checklist: [
      "All F&B / minibar / laundry charges posted",
      "Balance Due = 0.00 (or explicitly approved Agent Credit)",
      "Tax invoice / receipt handed to guest",
      "Room key collected",
      "Room marked Checked Out / Dirty for HK",
    ],
    mistakes: [
      "Checking out a guest before checking with Restaurant/Bar for un-posted room checks.",
      "Letting a walk-in/FIT leave with an unpaid balance without manager sign-off.",
      "Forgetting to collect the physical keycard/key.",
    ],
    tags: ["check-out", "checkout", "departure", "balance", "invoice", "key", "dirty", "turnover"],
  },
  {
    id: "night-audit",
    order: 10,
    track: "audit",
    title: "Night Audit / Day Close & Handover",
    durationMin: 6,
    summary: "Verify arrivals/departures, reconcile till cash & mBoB totals, run Night Audit cleanly, and brief the next shift.",
    route: "/night-audit",
    routeLabel: "Open Night Audit",
    whenToUse: "At the end of the operating day after Evening/Night handover checks are complete.",
    steps: [
      "Confirm all scheduled Arrivals are either checked in, updated, or properly marked No-Show / Cancelled with a note.",
      "Confirm all scheduled Departures are checked out (or extended if still in-house).",
      "Verify POS shifts are closed and all room-charge checks have posted to guest folios.",
      "Count physical cash in the drawer and compare against system Cash Collected; note any variance with explanation.",
      "Compare mBoB / QR journal totals against bank SMS / portal receipts.",
      "Open /night-audit, review the summary exceptions, and run Day Close to roll the business date forward cleanly.",
      "Prepare tomorrow's arrival room assignments and breakfast count sheet for the kitchen.",
    ],
    checklist: [
      "Zero unresolved arrivals or overdue departures",
      "All POS shifts closed",
      "Physical cash matches system Cash total",
      "mBoB journal refs match received payments",
      "Tomorrow's breakfast & arrival sheet ready",
    ],
    mistakes: [
      "Running Night Audit while overdue departures or unposted POS checks are still open.",
      "Rolling the business date twice by mistake.",
      "Hiding a cash variance instead of logging it in handover notes.",
    ],
    tags: ["night audit", "day close", "end of day", "reconcile", "cash", "handover", "business date", "no-show", "cancel"],
  },
];

export const FO_TRAINING_QA: TrainingQa[] = [
  {
    id: "qa-split-folio",
    question: "How do I split a guest folio or separate extras from the agent bill?",
    answer:
      "Keep room and contracted meals on the Agent/Group billing line, and settle personal extras (bar, laundry, minibar) directly on Cash/Card/mBoB with a separate note/receipt.",
    steps: [
      "Open the StayHub drawer for the room.",
      "Check the voucher/group note to confirm which items the agent covers.",
      "Post personal extras with clear item descriptions and collect payment directly from the guest at checkout (or via POS Cash/mBoB).",
    ],
    lessonId: "groups-agents",
    route: "/groups",
    routeLabel: "Open Groups",
    keywords: ["split", "folio", "agent", "extras", "separate", "personal", "bar", "laundry"],
  },
  {
    id: "qa-extend-stay",
    question: "A guest wants to extend their stay by 1 more night — what do I do?",
    answer:
      "Always check room availability on StayView BEFORE promising the same room, then update the departure date in StayHub.",
    steps: [
      "Open /stayview and verify the guest's current room is free for the extra night.",
      "If free, open StayHub → update check-out date → confirm rate & meal plan with the guest.",
      "If another booking already holds that room, offer a room move to an available room and record it in StayHub.",
    ],
    lessonId: "stayview-assign",
    route: "/stayview",
    routeLabel: "Open StayView",
    keywords: ["extend", "extra night", "longer", "stay", "departure", "change date"],
  },
  {
    id: "qa-room-move",
    question: "How do I move a checked-in guest to another room?",
    answer:
      "Use Room Move inside StayHub after confirming the target room is Clean/Inspected and free for the rest of their stay.",
    steps: [
      "Check /stayview or /floormap for a Clean vacant room of the right category.",
      "Open the guest's StayHub drawer → change/move room to the new room number.",
      "Notify Housekeeping so the old room is cleaned and update the key.",
    ],
    lessonId: "stayhub-folio",
    route: "/stayview",
    routeLabel: "Open StayView",
    keywords: ["move", "room move", "change room", "upgrade", "switch room"],
  },
  {
    id: "qa-mbob-missing",
    question: "Guest says they paid by mBoB but it's not showing — what should I do?",
    answer:
      "Never mark the folio Paid until the payment is verified by journal reference or bank SMS/statement.",
    steps: [
      "Ask the guest for the exact mBoB/mPAY Journal Number and timestamp.",
      "Check the hotel's bank SMS alert or statement for that exact amount and journal ref.",
      "Only once confirmed, record the payment with mode = mBoB QR and type the exact Journal Number.",
      "If not confirmed yet, keep the balance unpaid and escalate to Manager/Owner.",
    ],
    lessonId: "payments-mbob",
    route: "/desk",
    routeLabel: "Open Desk",
    keywords: ["mbob", "mpay", "qr", "screenshot", "journal", "missing", "not showing", "verify", "bank"],
  },
  {
    id: "qa-foc-vs-nobill",
    question: "What is the difference between Standard, Complementary (FOC), and No Bill?",
    answer:
      "Standard is a normal paid/taxable guest bill. Complementary (FOC) is an authorized free stay (like a tour guide comp). No Bill is a management-only non-invoiced internal stay.",
    steps: [
      "Default every normal booking to Standard.",
      "Only switch to FOC or No Bill with explicit Manager/Owner approval and write the reason in booking notes.",
      "Never use FOC to hide an unpaid balance.",
    ],
    lessonId: "billing-modes-gst",
    route: "/reservations",
    routeLabel: "Open Reservations",
    keywords: ["foc", "complementary", "no bill", "standard", "billing mode", "free", "comp"],
  },
  {
    id: "qa-void-charge",
    question: "I posted a wrong charge on a folio — how do I void it?",
    answer:
      "Never overwrite history silently. Void/reverse the line inside StayHub with a clear reason and Manager PIN.",
    steps: [
      "Open the StayHub drawer → locate the wrong folio line.",
      "Request Manager PIN authorization and write the exact reason (e.g., 'Duplicate laundry entry').",
      "Re-post the corrected line if needed and verify the new Balance Due.",
    ],
    lessonId: "stayhub-folio",
    route: "/desk",
    routeLabel: "Open Desk",
    keywords: ["void", "wrong", "mistake", "delete", "reverse", "remove charge", "pin", "duplicate"],
  },
  {
    id: "qa-unpaid-checkout",
    question: "Can I check out a guest who still has an unpaid balance?",
    answer:
      "Only if it is an approved Travel Agent / City Ledger credit stay — never let a normal FIT/walk-in leave unpaid without Manager approval.",
    steps: [
      "Check if the booking belongs to an approved Travel Agent on credit.",
      "If FIT/walk-in, politely collect the remaining Balance Due before handing over the final receipt.",
      "If an exception is needed, get Manager sign-off and document it clearly in the booking notes.",
    ],
    lessonId: "checkout-gate",
    route: "/desk",
    routeLabel: "Open Desk",
    keywords: ["unpaid", "balance", "checkout", "check out", "credit", "due", "leave"],
  },
  {
    id: "qa-working-vs-fiscal",
    question: "What is the difference between a Working Folio and a Tax Invoice?",
    answer:
      "A Working Folio is the live running balance during a stay. A Tax Invoice is the official numbered DRC GST fiscal document issued for billing/tax filing.",
    steps: [
      "Use the Working Folio while the guest is still in-house or reviewing charges.",
      "Issue the numbered Tax Invoice once charges, guest/company name, and TPN (if B2B) are final.",
      "Never create duplicate fiscal invoices for the same stay.",
    ],
    lessonId: "billing-modes-gst",
    route: "/reports",
    routeLabel: "Open Reports",
    keywords: ["working folio", "tax invoice", "fiscal", "invoice", "gst", "drc", "tpn", "receipt"],
  },
  {
    id: "qa-passport-id",
    question: "Where do I record guest passport, visa, or CID details?",
    answer:
      "Inside the guest's StayHub drawer / Guest profile during check-in — record ID for every adult staying in the room.",
    steps: [
      "Open StayHub for the arriving guest (or /guests).",
      "Upload or enter the CID (Bhutanese) or Passport/Visa/Route Permit (international/regional).",
      "Save companion details for any additional adults in the room.",
    ],
    lessonId: "checkin-immigration",
    route: "/guests",
    routeLabel: "Open Guests",
    keywords: ["passport", "id", "cid", "visa", "permit", "immigration", "document", "upload"],
  },
  {
    id: "qa-night-audit",
    question: "When should I run Night Audit / Day Close?",
    answer:
      "Once per day at the end of the operating day, after all arrivals, departures, POS shifts, and cash/mBoB counts are checked.",
    steps: [
      "Resolve any overdue departures or pending arrivals first.",
      "Confirm POS shifts are closed and room charges posted.",
      "Verify physical cash and mBoB totals match the system.",
      "Open /night-audit and run Day Close to roll to tomorrow's business date.",
    ],
    lessonId: "night-audit",
    route: "/night-audit",
    routeLabel: "Open Night Audit",
    keywords: ["night audit", "day close", "close day", "roll date", "end of day", "when"],
  },
  {
    id: "qa-shortcuts",
    question: "What keyboard shortcuts work on the Front Office Desk?",
    answer: "Use shortcuts to move faster without hunting menus during busy check-in waves.",
    steps: [
      "⌘K / Ctrl+K — Global search for any guest, booking ref, or room.",
      "⌘B / Ctrl+B — Open Fast Book studio immediately.",
      "⌘J / Ctrl+J — Open natural-language Action Dispatcher.",
      "J / K — Step down/up through the Desk worklist.",
    ],
    lessonId: "shift-start",
    route: "/desk",
    routeLabel: "Open Desk",
    keywords: ["shortcut", "keyboard", "hotkey", "fast", "search", "cmd", "ctrl"],
  },
];

export const FO_QUIZ_ITEMS: TrainingQuizItem[] = [
  {
    id: "q1",
    question: "A guest shows a phone screenshot of an mBoB payment, but there is no SMS or bank confirmation yet. What do you do?",
    options: [
      "Mark the folio Paid immediately as Cash so the guest can leave quickly.",
      "Keep the balance unpaid until verified via exact journal reference / bank alert, or escalate to Manager.",
      "Mark the booking as FOC so it clears from departures.",
    ],
    correctIndex: 1,
    explanation: "Never mark a folio Paid on an unverified screenshot — always match the exact Journal Reference against bank confirmation.",
  },
  {
    id: "q2",
    question: "A walk-in asks for a room and says 'maybe 1 or 2 people'. What should you enter in Fast Book?",
    options: [
      "Leave Adults blank so the system assumes 2.",
      "Confirm the exact Adult and Child count with the guest and record both separately.",
      "Put everyone under Adults.",
    ],
    correctIndex: 1,
    explanation: "Accurate adult and child counts drive room rates, tax, and kitchen breakfast/meal planning — never guess occupancy.",
  },
  {
    id: "q3",
    question: "Before promising a checked-in guest they can stay 1 extra night in the same room, what must you check first?",
    options: [
      "Check /stayview to verify no other booking holds that room tomorrow.",
      "Nothing — just update the invoice at checkout.",
      "Only ask Housekeeping.",
    ],
    correctIndex: 0,
    explanation: "Checking /stayview prevents double-booking and room collisions with tomorrow's arrivals.",
  },
  {
    id: "q4",
    question: "You accidentally posted a laundry bag twice on Room 204's folio. How do you fix it?",
    options: [
      "Wait until Night Audit to erase it.",
      "Void the duplicate line inside StayHub with a written reason and Manager PIN.",
      "Mark the room as No Bill.",
    ],
    correctIndex: 1,
    explanation: "Money history stays auditable: voids require a clear reason and Manager PIN inside StayHub.",
  },
  {
    id: "q5",
    question: "When should you run Night Audit / Day Close?",
    options: [
      "At the start of the morning shift before breakfast.",
      "Anytime someone checks in.",
      "At the end of the day after arrivals/departures are resolved, POS shifts are closed, and cash/mBoB are reconciled.",
    ],
    correctIndex: 2,
    explanation: "Running Day Close prematurely causes overdue departures and unposted POS bills to carry across dates.",
  },
];

export const MEAL_PLANS = [
  { code: "EP", name: "European Plan", detail: "Room only — no meals included." },
  { code: "CP", name: "Continental Plan", detail: "Room + Breakfast included." },
  { code: "MAP", name: "Modified American Plan", detail: "Room + Breakfast + Dinner (or Lunch) included." },
  { code: "AP", name: "American Plan", detail: "Room + Breakfast + Lunch + Dinner included." },
];

export const BILLING_MODES = [
  { code: "Standard", detail: "Normal taxable guest/agent bill (SC + DRC GST apply)." },
  { code: "Complementary (FOC)", detail: "Authorized free stay (guide/owner comp). Approval note required." },
  { code: "No Bill", detail: "Management-only internal stay with no invoice issued." },
];

/** Fast local keyword-scoring matcher so staff get instant answers inside the app. */
export function answerFoTrainingQuestion(rawQuery: string): {
  matches: TrainingQa[];
  relatedLessons: TrainingLesson[];
} {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return { matches: FO_TRAINING_QA.slice(0, 4), relatedLessons: [] };
  }
  const tokens = q
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const scoreText = (text: string, boostKeywords: string[] = []) => {
    const hay = text.toLowerCase();
    let score = 0;
    if (hay.includes(q)) score += 10;
    for (const kw of boostKeywords) {
      if (q.includes(kw.toLowerCase())) score += 6;
      if (tokens.some((t) => kw.toLowerCase().includes(t) || t.includes(kw.toLowerCase()))) {
        score += 3;
      }
    }
    for (const t of tokens) {
      if (hay.includes(t)) score += 2;
    }
    return score;
  };

  const matches = FO_TRAINING_QA.map((item) => ({
    item,
    score: scoreText(`${item.question} ${item.answer} ${item.steps.join(" ")}`, item.keywords),
  }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((r) => r.item);

  const relatedLessons = FO_TRAINING_LESSONS.map((lesson) => ({
    lesson,
    score: scoreText(
      `${lesson.title} ${lesson.summary} ${lesson.whenToUse} ${lesson.steps.join(" ")}`,
      lesson.tags,
    ),
  }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((r) => r.lesson);

  return { matches, relatedLessons };
}
