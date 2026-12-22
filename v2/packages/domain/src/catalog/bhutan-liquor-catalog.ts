export type LiquorCategory =
  | "Bhutanese Whisky"
  | "Bhutanese Spirits & Wine"
  | "Bhutanese Beer"
  | "Duty Free Whisky"
  | "Duty Free Vodka, Gin & Rum"
  | "Duty Free Wine & Liqueurs"
  | "Mixers & Soft Drinks";

export type MasterLiquorItem = {
  sku: string;
  name: string;
  brand: string;
  origin: "Bhutan Local (AWP/Domestic)" | "Bhutan Duty Free (Imported)";
  category: LiquorCategory;
  bottleMl: number;
  bottlesPerCarton: number;
  pegMl: number | null; // null for beer / cans / mixers sold per unit
  defaultPegPrice: number | null;
  defaultBottlePrice: number;
  defaultSelected?: boolean;
};

export const BHUTAN_LIQUOR_CATALOG: MasterLiquorItem[] = [
  // Bhutanese Whisky (AWP / Domestic)
  { sku: "BT-K5-750", name: "K5 Himalayan Whisky (750 ml)", brand: "K5", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 140, defaultBottlePrice: 2400, defaultSelected: true },
  { sku: "BT-1907-750", name: "1907 Single Malt Whisky (750 ml)", brand: "1907", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 260, defaultBottlePrice: 4800 },
  { sku: "BT-SC-750", name: "Special Courier Whisky (750 ml)", brand: "Special Courier", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 90, defaultBottlePrice: 1200, defaultSelected: true },
  { sku: "BT-SC-375", name: "Special Courier Whisky (375 ml)", brand: "Special Courier", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 375, bottlesPerCarton: 24, pegMl: 30, defaultPegPrice: 90, defaultBottlePrice: 650 },
  { sku: "BT-BH-750", name: "Bhutan Highland Whisky (750 ml)", brand: "Bhutan Highland", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 80, defaultBottlePrice: 1000 },
  { sku: "BT-BH-375", name: "Bhutan Highland Whisky (375 ml)", brand: "Bhutan Highland", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 375, bottlesPerCarton: 24, pegMl: 30, defaultPegPrice: 80, defaultBottlePrice: 550 },
  { sku: "BT-BH-180", name: "Bhutan Highland Whisky (180 ml)", brand: "Bhutan Highland", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 180, bottlesPerCarton: 48, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 280 },
  { sku: "BT-MISTY-750", name: "Misty Peak Whisky (750 ml)", brand: "Misty Peak", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 90, defaultBottlePrice: 1100 },
  { sku: "BT-RAVEN-750", name: "Raven Premium Whisky (750 ml)", brand: "Raven", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 110, defaultBottlePrice: 1500 },
  { sku: "BT-BLKMNT-750", name: "Black Mountain Whisky (750 ml)", brand: "Black Mountain", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 110, defaultBottlePrice: 1500 },
  { sku: "BT-TAKIN-750", name: "Takin Whisky (750 ml)", brand: "Takin", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 100, defaultBottlePrice: 1300 },
  { sku: "BT-CHUNGMA-750", name: "Chungma Whisky (750 ml)", brand: "Chungma", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 90, defaultBottlePrice: 1150 },

  // Bhutanese Spirits & Wine
  { sku: "BT-DRUM-750", name: "Dragon Rum (750 ml)", brand: "Dragon", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Spirits & Wine", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 90, defaultBottlePrice: 1200 },
  { sku: "BT-ZUMZIN-750", name: "Zumzin Peach Wine (750 ml)", brand: "Zumzin", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Spirits & Wine", bottleMl: 750, bottlesPerCarton: 12, pegMl: 150, defaultPegPrice: 240, defaultBottlePrice: 1100, defaultSelected: true },
  { sku: "BT-TAKIN-WINE-750", name: "Takin Wine (Red / White, 750 ml)", brand: "Takin", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Spirits & Wine", bottleMl: 750, bottlesPerCarton: 12, pegMl: 150, defaultPegPrice: 260, defaultBottlePrice: 1250 },
  { sku: "BT-ARA-750", name: "Traditional Ara (750 ml)", brand: "Local", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Spirits & Wine", bottleMl: 750, bottlesPerCarton: 12, pegMl: 60, defaultPegPrice: 100, defaultBottlePrice: 600 },
  { sku: "BT-ROCKBEE-750", name: "Rockbee Vodka (750 ml)", brand: "Rockbee", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Spirits & Wine", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 90, defaultBottlePrice: 1100 },
  { sku: "BT-XXR-750", name: "Bhutan XXR Rum (750 ml)", brand: "AWP", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Spirits & Wine", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 80, defaultBottlePrice: 950 },

  // Bhutanese Beer
  { sku: "BT-DRUK11K-500", name: "Druk 11000 Strong Beer (500 ml Can)", brand: "Druk", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Beer", bottleMl: 500, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 180, defaultSelected: true },
  { sku: "BT-DRUK11K-650", name: "Druk 11000 Strong Beer (650 ml Bottle)", brand: "Druk", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Beer", bottleMl: 650, bottlesPerCarton: 12, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 220, defaultSelected: true },
  { sku: "BT-DRUK-LAGER-500", name: "Druk Lager Beer (500 ml Can)", brand: "Druk", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Beer", bottleMl: 500, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 160, defaultSelected: true },
  { sku: "BT-DRUK-SUP-500", name: "Druk Supreme (500 ml Can)", brand: "Druk", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Beer", bottleMl: 500, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 190 },
  { sku: "BT-REDPANDA-500", name: "Red Panda Weiss Beer (500 ml Bottle)", brand: "Red Panda", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Beer", bottleMl: 500, bottlesPerCarton: 20, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 280, defaultSelected: true },
  { sku: "BT-DRUK-330", name: "Druk Lager / 11000 (330 ml Can)", brand: "Druk", origin: "Bhutan Local (AWP/Domestic)", category: "Bhutanese Beer", bottleMl: 330, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 130 },

  // Duty Free Whisky (1000ml / 750ml)
  { sku: "DF-JW-RED-1000", name: "Johnnie Walker Red Label (1000 ml)", brand: "Johnnie Walker", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 220, defaultBottlePrice: 4800, defaultSelected: true },
  { sku: "DF-JW-BLK-1000", name: "Johnnie Walker Black Label (1000 ml)", brand: "Johnnie Walker", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 320, defaultBottlePrice: 6800, defaultSelected: true },
  { sku: "DF-JW-DBLK-1000", name: "Johnnie Walker Double Black (1000 ml)", brand: "Johnnie Walker", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 380, defaultBottlePrice: 7800 },
  { sku: "DF-JW-GOLD-1000", name: "Johnnie Walker Gold Reserve (1000 ml)", brand: "Johnnie Walker", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 480, defaultBottlePrice: 9800 },
  { sku: "DF-JW-BLUE-750", name: "Johnnie Walker Blue Label (750 ml)", brand: "Johnnie Walker", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 750, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 1600, defaultBottlePrice: 28000 },
  { sku: "DF-CHIVAS-12-1000", name: "Chivas Regal 12 YO (1000 ml)", brand: "Chivas Regal", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 350, defaultBottlePrice: 7500 },
  { sku: "DF-CHIVAS-18-1000", name: "Chivas Regal 18 YO (1000 ml)", brand: "Chivas Regal", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 650, defaultBottlePrice: 13500 },
  { sku: "DF-GLENF-12-1000", name: "Glenfiddich 12 YO Single Malt (1000 ml)", brand: "Glenfiddich", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 420, defaultBottlePrice: 9000 },
  { sku: "DF-GLENF-15-1000", name: "Glenfiddich 15 YO Single Malt (1000 ml)", brand: "Glenfiddich", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 550, defaultBottlePrice: 11800 },
  { sku: "DF-GLENL-12-1000", name: "The Glenlivet 12 YO (1000 ml)", brand: "Glenlivet", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 420, defaultBottlePrice: 9000 },
  { sku: "DF-JD-NO7-1000", name: "Jack Daniel's Old No. 7 (1000 ml)", brand: "Jack Daniel's", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 300, defaultBottlePrice: 6500 },
  { sku: "DF-JD-HONEY-1000", name: "Jack Daniel's Tennessee Honey (1000 ml)", brand: "Jack Daniel's", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 300, defaultBottlePrice: 6400 },
  { sku: "DF-JAMESON-1000", name: "Jameson Irish Whiskey (1000 ml)", brand: "Jameson", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 260, defaultBottlePrice: 5500 },
  { sku: "DF-BALLANTINES-1000", name: "Ballantine's Finest (1000 ml)", brand: "Ballantine's", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 220, defaultBottlePrice: 4600 },
  { sku: "DF-TEACHERS-1000", name: "Teacher's Highland Cream (1000 ml)", brand: "Teacher's", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 200, defaultBottlePrice: 4200 },
  { sku: "DF-100PIPERS-1000", name: "100 Pipers Scotch (1000 ml)", brand: "100 Pipers", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 200, defaultBottlePrice: 4200 },
  { sku: "DF-BLACKDOG-750", name: "Black Dog Centenary / Reserve (750 ml)", brand: "Black Dog", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Whisky", bottleMl: 750, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 210, defaultBottlePrice: 3800 },

  // Duty Free Vodka, Gin & Rum
  { sku: "DF-SMIRNOFF-1000", name: "Smirnoff Red Vodka (1000 ml)", brand: "Smirnoff", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 180, defaultBottlePrice: 3200, defaultSelected: true },
  { sku: "DF-ABSOLUT-1000", name: "Absolut Blue Vodka (1000 ml)", brand: "Absolut", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 220, defaultBottlePrice: 4200 },
  { sku: "DF-GREYGOOSE-1000", name: "Grey Goose Vodka (1000 ml)", brand: "Grey Goose", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 420, defaultBottlePrice: 8200 },
  { sku: "DF-BOMBAY-1000", name: "Bombay Sapphire Gin (1000 ml)", brand: "Bombay Sapphire", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 260, defaultBottlePrice: 5200 },
  { sku: "DF-HENDRICKS-1000", name: "Hendrick's Gin (1000 ml)", brand: "Hendrick's", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 6, pegMl: 30, defaultPegPrice: 380, defaultBottlePrice: 7400 },
  { sku: "DF-BACARDI-1000", name: "Bacardi Carta Blanca Rum (1000 ml)", brand: "Bacardi", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 200, defaultBottlePrice: 3800 },
  { sku: "DF-CMORGAN-1000", name: "Captain Morgan Spiced Rum (1000 ml)", brand: "Captain Morgan", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Vodka, Gin & Rum", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 200, defaultBottlePrice: 3800 },

  // Duty Free Wine & Liqueurs
  { sku: "DF-BAILEYS-1000", name: "Baileys Original Irish Cream (1000 ml)", brand: "Baileys", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Wine & Liqueurs", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 60, defaultPegPrice: 320, defaultBottlePrice: 5200 },
  { sku: "DF-JAGER-1000", name: "Jägermeister (1000 ml)", brand: "Jägermeister", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Wine & Liqueurs", bottleMl: 1000, bottlesPerCarton: 12, pegMl: 30, defaultPegPrice: 240, defaultBottlePrice: 4600 },
  { sku: "DF-WINE-RED-750", name: "Imported Red Wine (House, 750 ml)", brand: "Duty Free", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Wine & Liqueurs", bottleMl: 750, bottlesPerCarton: 6, pegMl: 150, defaultPegPrice: 450, defaultBottlePrice: 2200 },
  { sku: "DF-WINE-WHT-750", name: "Imported White Wine (House, 750 ml)", brand: "Duty Free", origin: "Bhutan Duty Free (Imported)", category: "Duty Free Wine & Liqueurs", bottleMl: 750, bottlesPerCarton: 6, pegMl: 150, defaultPegPrice: 450, defaultBottlePrice: 2200 },

  // Mixers & Soft Drinks
  { sku: "MX-WATER-1000", name: "Mineral Water (1 L Bottle)", brand: "Local", origin: "Bhutan Local (AWP/Domestic)", category: "Mixers & Soft Drinks", bottleMl: 1000, bottlesPerCarton: 12, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 50, defaultSelected: true },
  { sku: "MX-COKE-330", name: "Coca-Cola / Sprite / Fanta (330 ml Can)", brand: "Coca-Cola", origin: "Bhutan Local (AWP/Domestic)", category: "Mixers & Soft Drinks", bottleMl: 330, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 90, defaultSelected: true },
  { sku: "MX-SODA-330", name: "Club Soda (330 ml)", brand: "Mixer", origin: "Bhutan Local (AWP/Domestic)", category: "Mixers & Soft Drinks", bottleMl: 330, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 70, defaultSelected: true },
  { sku: "MX-TONIC-330", name: "Tonic Water (330 ml)", brand: "Mixer", origin: "Bhutan Local (AWP/Domestic)", category: "Mixers & Soft Drinks", bottleMl: 330, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 120 },
  { sku: "MX-REDBULL-250", name: "Red Bull Energy Drink (250 ml)", brand: "Red Bull", origin: "Bhutan Duty Free (Imported)", category: "Mixers & Soft Drinks", bottleMl: 250, bottlesPerCarton: 24, pegMl: null, defaultPegPrice: null, defaultBottlePrice: 220 },
];
