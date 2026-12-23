/** Most frequent at Bhutan desks first; the rest alphabetical. */
export const COMMON_NATIONALITIES = [
  "Bhutanese",
  "Indian",
  "Bangladeshi",
  "Maldivian",
  "American",
  "British",
  "Chinese",
  "Japanese",
  "Thai",
  "Singaporean",
  "Malaysian",
  "Australian",
  "German",
  "French",
] as const;

const OTHER_NATIONALITIES = [
  "Afghan", "Albanian", "Algerian", "Andorran", "Angolan", "Argentine", "Armenian", "Austrian",
  "Azerbaijani", "Bahamian", "Bahraini", "Barbadian", "Belarusian", "Belgian", "Belizean",
  "Beninese", "Bolivian", "Bosnian", "Botswanan", "Brazilian", "Bruneian", "Bulgarian",
  "Burkinabe", "Burmese", "Burundian", "Cambodian", "Cameroonian", "Canadian", "Cape Verdean",
  "Central African", "Chadian", "Chilean", "Colombian", "Comoran", "Congolese", "Costa Rican",
  "Croatian", "Cuban", "Cypriot", "Czech", "Danish", "Djiboutian", "Dominican", "Dutch",
  "East Timorese", "Ecuadorian", "Egyptian", "Emirati", "Equatorial Guinean", "Eritrean",
  "Estonian", "Eswatini", "Ethiopian", "Fijian", "Filipino", "Finnish", "Gabonese", "Gambian",
  "Georgian", "Ghanaian", "Greek", "Grenadian", "Guatemalan", "Guinean", "Guyanese", "Haitian",
  "Honduran", "Hong Konger", "Hungarian", "Icelandic", "Indonesian", "Iranian", "Iraqi", "Irish",
  "Israeli", "Italian", "Ivorian", "Jamaican", "Jordanian", "Kazakh", "Kenyan", "Kiribati",
  "Korean (South)", "Korean (North)", "Kosovar", "Kuwaiti", "Kyrgyz", "Lao", "Latvian",
  "Lebanese", "Liberian", "Libyan", "Liechtensteiner", "Lithuanian", "Luxembourgish",
  "Macanese", "Malagasy", "Malawian", "Malian", "Maltese", "Marshallese", "Mauritanian",
  "Mauritian", "Mexican", "Micronesian", "Moldovan", "Monegasque", "Mongolian", "Montenegrin",
  "Moroccan", "Mozambican", "Namibian", "Nauruan", "Nepali", "New Zealander", "Nicaraguan",
  "Nigerian", "Nigerien", "North Macedonian", "Norwegian", "Omani", "Pakistani", "Palauan",
  "Palestinian", "Panamanian", "Papua New Guinean", "Paraguayan", "Peruvian", "Polish",
  "Portuguese", "Qatari", "Romanian", "Russian", "Rwandan", "Saint Lucian", "Salvadoran",
  "Samoan", "Sammarinese", "Saudi", "Senegalese", "Serbian", "Seychellois", "Sierra Leonean",
  "Slovak", "Slovenian", "Solomon Islander", "Somali", "South African", "South Sudanese",
  "Spanish", "Sri Lankan", "Sudanese", "Surinamese", "Swedish", "Swiss", "Syrian", "Taiwanese",
  "Tajik", "Tanzanian", "Togolese", "Tongan", "Trinidadian", "Tunisian", "Turkish", "Turkmen",
  "Tuvaluan", "Ugandan", "Ukrainian", "Uruguayan", "Uzbek", "Vanuatuan", "Venezuelan",
  "Vietnamese", "Yemeni", "Zambian", "Zimbabwean",
];

export const NATIONALITIES: readonly string[] = [...COMMON_NATIONALITIES, ...OTHER_NATIONALITIES];

/** Prefix matches first, then word / substring matches; keeps list order inside each band. */
export function searchNationalities(query: string, limit = 8): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return NATIONALITIES.slice(0, limit);
  const prefix: string[] = [];
  const word: string[] = [];
  const inner: string[] = [];
  for (const n of NATIONALITIES) {
    const l = n.toLowerCase();
    if (l.startsWith(q)) prefix.push(n);
    else if (l.split(/[\s()-]+/).some((w) => w.startsWith(q))) word.push(n);
    else if (l.includes(q)) inner.push(n);
  }
  return [...prefix, ...word, ...inner].slice(0, limit);
}

/** Exact list entry for a typed value (case-insensitive), else the trimmed text as typed. */
export function canonicalNationality(value: string): string {
  const v = value.trim();
  const hit = NATIONALITIES.find((n) => n.toLowerCase() === v.toLowerCase());
  return hit ?? v;
}
