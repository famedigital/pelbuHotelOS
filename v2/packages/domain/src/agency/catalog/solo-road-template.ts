/** Solo road · west and central Bhutan — DNA from Touritinerary itinerary-templates.json */

export type TripTemplateDaySeed = {
  day: number;
  move: string;
  sights?: string;
  journal: string;
  stay: string;
  overnightDzongkhag: string;
};

export type TripTemplateStaySeed = {
  city: string;
  nights: number;
  name: string;
  note?: string;
  catalogHint?: string;
};

export type TripTemplateSeed = {
  id: string;
  slug: string;
  name: string;
  subtype: string;
  route: string;
  dayCount: number;
  nights: number;
  pax: number;
  vehicle: string;
  meals: string;
  entry: string;
  guestPrice: {
    currency: string;
    landUsd: number;
    sdfUsd: number;
    totalUsd: number;
    note: string;
  };
  internalCost: {
    fxNuPerUsd: number;
    guideNuPerDay: number;
    guideDays: number;
    carNuPerDay: number;
    carDays: number;
    hotelNuPerNightMap: number;
    hotelNights: number;
    entriesNu: number;
    agencyUsdPerDay: number;
    visaUsd: number;
    sdfUsdPerNight: number;
  };
  stays: TripTemplateStaySeed[];
  days: TripTemplateDaySeed[];
};

export const SOLO_ROAD_WEST_CENTRAL: TripTemplateSeed = {
  id: "a1000000-0000-4000-8000-000000000001",
  slug: "solo-road-west-central",
  name: "Solo road · west and central Bhutan",
  subtype: "10 days · 10 nights · private · 1 adult",
  route:
    "Phuentsholing → Thimphu → Phobjikha → Bumthang → Punakha → Paro → Phuentsholing",
  dayCount: 10,
  nights: 10,
  pax: 1,
  vehicle: "Kia Seltos, new model",
  meals: "Breakfast and dinner at the house. Lunch not included.",
  entry: "Jaigaon–Phuentsholing",
  guestPrice: {
    currency: "USD",
    landUsd: 2051,
    sdfUsd: 1000,
    totalUsd: 3051,
    note: "Guest page shows land and SDF only. Flights outside this figure.",
  },
  internalCost: {
    fxNuPerUsd: 84,
    guideNuPerDay: 3000,
    guideDays: 10,
    carNuPerDay: 5000,
    carDays: 10,
    hotelNuPerNightMap: 4000,
    hotelNights: 10,
    entriesNu: 6900,
    agencyUsdPerDay: 50,
    visaUsd: 40,
    sdfUsdPerNight: 100,
  },
  stays: [
    {
      city: "Thimphu",
      nights: 3,
      name: "Pelbu Suites",
      note: "Prefer Innora when linked",
      catalogHint: "Pelbu Suites",
    },
    { city: "Wangdue Phodrang", nights: 1, name: "Namgay Choling", catalogHint: "Namgay" },
    { city: "Bumthang", nights: 1, name: "Kaila Guest House", catalogHint: "Kaila" },
    {
      city: "Punakha",
      nights: 2,
      name: "Punakha hotel or farmhouse",
      catalogHint: "Leki Wangmo",
    },
    { city: "Paro", nights: 2, name: "Golden Paddy Field or similar", catalogHint: "Golden" },
    {
      city: "Phuentsholing",
      nights: 1,
      name: "Central Hotel",
      catalogHint: "Central Hotel",
    },
  ],
  days: [
    {
      day: 1,
      move: "Phuentsholing → Thimphu",
      journal:
        "Enter at the Phuentsholing gate, then the highway climb to Thimphu. A road day, not a temple day. Lunch on the road.",
      stay: "Pelbu Suites",
      overnightDzongkhag: "Thimphu",
    },
    {
      day: 2,
      move: "Thimphu",
      sights: "Buddha Dordenma, National Memorial Chorten",
      journal:
        "Morning at Buddha Dordenma above the valley. Afternoon walking the National Memorial Chorten.",
      stay: "Pelbu Suites",
      overnightDzongkhag: "Thimphu",
    },
    {
      day: 3,
      move: "Thimphu",
      sights: "Tashichho Dzong, Motithang Takin Preserve",
      journal:
        "Morning at Tashichho Dzong. Afternoon at the takin preserve in Motithang.",
      stay: "Pelbu Suites",
      overnightDzongkhag: "Thimphu",
    },
    {
      day: 4,
      move: "Thimphu → Phobjikha",
      sights: "Dochula, Gangtey",
      journal:
        "Stop at the Dochula chortens, then Gangtey Monastery and the valley trail. Crane season is November and December; a sighting is not a promise.",
      stay: "Namgay Choling",
      overnightDzongkhag: "Wangdue Phodrang",
    },
    {
      day: 5,
      move: "Phobjikha → Bumthang",
      sights: "Pele La, Chendebji, Trongsa Dzong",
      journal:
        "Long road over Pele La, stop at Chendebji, visit Trongsa Dzong, night in Bumthang. Valley temples wait for the next morning.",
      stay: "Kaila Guest House",
      overnightDzongkhag: "Bumthang",
    },
    {
      day: 6,
      move: "Bumthang → Punakha",
      sights: "Mebartsho, Kurjey Lhakhang, Jambay Lhakhang, Jakar Dzong",
      journal:
        "Morning in the Bumthang valley, then the drive west to Punakha. Night at a hotel or farmhouse, same package price.",
      stay: "Punakha hotel or farmhouse",
      overnightDzongkhag: "Punakha",
    },
    {
      day: 7,
      move: "Punakha",
      sights: "Punakha Dzong, Chimi Lhakhang, Khamsum Yulley, Sangchhen Dorji Lhuendrup",
      journal:
        "Punakha Dzong, then Chimi Lhakhang through the fields, Khamsum, and Sangchhen. Same house.",
      stay: "Same house",
      overnightDzongkhag: "Punakha",
    },
    {
      day: 8,
      move: "Punakha → Paro",
      sights: "Tamchog Lhakhang iron bridge",
      journal:
        "Drive west. The stop is Tamchog Lhakhang and the iron bridge. Taktsang is the next day.",
      stay: "Golden Paddy Field or similar",
      overnightDzongkhag: "Paro",
    },
    {
      day: 9,
      move: "Paro",
      sights: "Kyichu Lhakhang, Rinpung Dzong, National Museum, Taktsang",
      journal:
        "Morning on the valley floor at Kyichu, Rinpung, and the museum. Taktsang is a walk up through the pines, not a drive to the door.",
      stay: "Golden Paddy Field or similar",
      overnightDzongkhag: "Paro",
    },
    {
      day: 10,
      move: "Paro → Phuentsholing",
      journal:
        "Highway south to the gate. Night at Central Hotel. India onward is arranged in Jaigaon once the town is named.",
      stay: "Central Hotel",
      overnightDzongkhag: "Chhukha",
    },
  ],
};

export const PLATFORM_TRIP_TEMPLATES: TripTemplateSeed[] = [SOLO_ROAD_WEST_CENTRAL];
