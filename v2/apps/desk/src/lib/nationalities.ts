/** Nationality catalog for Bhutan desks: demonym stored on the stay, country + ISO for search and flags. */

export type NationalityRecord = {
  nationality: string;
  country: string;
  iso2: string;
};

type NatRow = readonly [nationality: string, country: string, iso2: string];

/** Most frequent at Bhutan desks first; the rest alphabetical by demonym. */
const COMMON_ROWS: readonly NatRow[] = [
  ["Bhutanese", "Bhutan", "BT"],
  ["Indian", "India", "IN"],
  ["Bangladeshi", "Bangladesh", "BD"],
  ["Maldivian", "Maldives", "MV"],
  ["American", "United States", "US"],
  ["British", "United Kingdom", "GB"],
  ["Chinese", "China", "CN"],
  ["Japanese", "Japan", "JP"],
  ["Thai", "Thailand", "TH"],
  ["Singaporean", "Singapore", "SG"],
  ["Malaysian", "Malaysia", "MY"],
  ["Australian", "Australia", "AU"],
  ["German", "Germany", "DE"],
  ["French", "France", "FR"],
];

const OTHER_ROWS: readonly NatRow[] = [
  ["Afghan", "Afghanistan", "AF"],
  ["Albanian", "Albania", "AL"],
  ["Algerian", "Algeria", "DZ"],
  ["Andorran", "Andorra", "AD"],
  ["Angolan", "Angola", "AO"],
  ["Antiguan", "Antigua and Barbuda", "AG"],
  ["Argentine", "Argentina", "AR"],
  ["Armenian", "Armenia", "AM"],
  ["Austrian", "Austria", "AT"],
  ["Azerbaijani", "Azerbaijan", "AZ"],
  ["Bahamian", "Bahamas", "BS"],
  ["Bahraini", "Bahrain", "BH"],
  ["Barbadian", "Barbados", "BB"],
  ["Belarusian", "Belarus", "BY"],
  ["Belgian", "Belgium", "BE"],
  ["Belizean", "Belize", "BZ"],
  ["Beninese", "Benin", "BJ"],
  ["Bissau-Guinean", "Guinea-Bissau", "GW"],
  ["Bolivian", "Bolivia", "BO"],
  ["Bosnian", "Bosnia and Herzegovina", "BA"],
  ["Botswanan", "Botswana", "BW"],
  ["Brazilian", "Brazil", "BR"],
  ["Bruneian", "Brunei", "BN"],
  ["Bulgarian", "Bulgaria", "BG"],
  ["Burkinabe", "Burkina Faso", "BF"],
  ["Burmese", "Myanmar", "MM"],
  ["Burundian", "Burundi", "BI"],
  ["Cambodian", "Cambodia", "KH"],
  ["Cameroonian", "Cameroon", "CM"],
  ["Canadian", "Canada", "CA"],
  ["Cape Verdean", "Cabo Verde", "CV"],
  ["Central African", "Central African Republic", "CF"],
  ["Chadian", "Chad", "TD"],
  ["Chilean", "Chile", "CL"],
  ["Colombian", "Colombia", "CO"],
  ["Comoran", "Comoros", "KM"],
  ["Congolese", "Republic of the Congo", "CG"],
  ["Congolese (DRC)", "Democratic Republic of the Congo", "CD"],
  ["Costa Rican", "Costa Rica", "CR"],
  ["Croatian", "Croatia", "HR"],
  ["Cuban", "Cuba", "CU"],
  ["Cypriot", "Cyprus", "CY"],
  ["Czech", "Czechia", "CZ"],
  ["Danish", "Denmark", "DK"],
  ["Djiboutian", "Djibouti", "DJ"],
  ["Dominican", "Dominican Republic", "DO"],
  ["Dominican (Dominica)", "Dominica", "DM"],
  ["Dutch", "Netherlands", "NL"],
  ["East Timorese", "Timor-Leste", "TL"],
  ["Ecuadorian", "Ecuador", "EC"],
  ["Egyptian", "Egypt", "EG"],
  ["Emirati", "United Arab Emirates", "AE"],
  ["Equatorial Guinean", "Equatorial Guinea", "GQ"],
  ["Eritrean", "Eritrea", "ER"],
  ["Estonian", "Estonia", "EE"],
  ["Eswatini", "Eswatini", "SZ"],
  ["Ethiopian", "Ethiopia", "ET"],
  ["Fijian", "Fiji", "FJ"],
  ["Filipino", "Philippines", "PH"],
  ["Finnish", "Finland", "FI"],
  ["Gabonese", "Gabon", "GA"],
  ["Gambian", "Gambia", "GM"],
  ["Georgian", "Georgia", "GE"],
  ["Ghanaian", "Ghana", "GH"],
  ["Greek", "Greece", "GR"],
  ["Grenadian", "Grenada", "GD"],
  ["Guatemalan", "Guatemala", "GT"],
  ["Guinean", "Guinea", "GN"],
  ["Guyanese", "Guyana", "GY"],
  ["Haitian", "Haiti", "HT"],
  ["Honduran", "Honduras", "HN"],
  ["Hong Konger", "Hong Kong", "HK"],
  ["Hungarian", "Hungary", "HU"],
  ["Icelandic", "Iceland", "IS"],
  ["Indonesian", "Indonesia", "ID"],
  ["Iranian", "Iran", "IR"],
  ["Iraqi", "Iraq", "IQ"],
  ["Irish", "Ireland", "IE"],
  ["Israeli", "Israel", "IL"],
  ["Italian", "Italy", "IT"],
  ["Ivorian", "Côte d'Ivoire", "CI"],
  ["Jamaican", "Jamaica", "JM"],
  ["Jordanian", "Jordan", "JO"],
  ["Kazakh", "Kazakhstan", "KZ"],
  ["Kenyan", "Kenya", "KE"],
  ["Kiribati", "Kiribati", "KI"],
  ["Kittitian", "Saint Kitts and Nevis", "KN"],
  ["Korean (North)", "North Korea", "KP"],
  ["Korean (South)", "South Korea", "KR"],
  ["Kosovar", "Kosovo", "XK"],
  ["Kuwaiti", "Kuwait", "KW"],
  ["Kyrgyz", "Kyrgyzstan", "KG"],
  ["Lao", "Laos", "LA"],
  ["Latvian", "Latvia", "LV"],
  ["Lebanese", "Lebanon", "LB"],
  ["Basotho", "Lesotho", "LS"],
  ["Liberian", "Liberia", "LR"],
  ["Libyan", "Libya", "LY"],
  ["Liechtensteiner", "Liechtenstein", "LI"],
  ["Lithuanian", "Lithuania", "LT"],
  ["Luxembourgish", "Luxembourg", "LU"],
  ["Macanese", "Macao", "MO"],
  ["Malagasy", "Madagascar", "MG"],
  ["Malawian", "Malawi", "MW"],
  ["Malian", "Mali", "ML"],
  ["Maltese", "Malta", "MT"],
  ["Marshallese", "Marshall Islands", "MH"],
  ["Mauritanian", "Mauritania", "MR"],
  ["Mauritian", "Mauritius", "MU"],
  ["Mexican", "Mexico", "MX"],
  ["Micronesian", "Micronesia", "FM"],
  ["Moldovan", "Moldova", "MD"],
  ["Monegasque", "Monaco", "MC"],
  ["Mongolian", "Mongolia", "MN"],
  ["Montenegrin", "Montenegro", "ME"],
  ["Moroccan", "Morocco", "MA"],
  ["Mozambican", "Mozambique", "MZ"],
  ["Namibian", "Namibia", "NA"],
  ["Nauruan", "Nauru", "NR"],
  ["Nepali", "Nepal", "NP"],
  ["New Zealander", "New Zealand", "NZ"],
  ["Nicaraguan", "Nicaragua", "NI"],
  ["Nigerien", "Niger", "NE"],
  ["Nigerian", "Nigeria", "NG"],
  ["North Macedonian", "North Macedonia", "MK"],
  ["Norwegian", "Norway", "NO"],
  ["Omani", "Oman", "OM"],
  ["Pakistani", "Pakistan", "PK"],
  ["Palauan", "Palau", "PW"],
  ["Palestinian", "Palestine", "PS"],
  ["Panamanian", "Panama", "PA"],
  ["Papua New Guinean", "Papua New Guinea", "PG"],
  ["Paraguayan", "Paraguay", "PY"],
  ["Peruvian", "Peru", "PE"],
  ["Polish", "Poland", "PL"],
  ["Portuguese", "Portugal", "PT"],
  ["Puerto Rican", "Puerto Rico", "PR"],
  ["Qatari", "Qatar", "QA"],
  ["Romanian", "Romania", "RO"],
  ["Russian", "Russia", "RU"],
  ["Rwandan", "Rwanda", "RW"],
  ["Saint Lucian", "Saint Lucia", "LC"],
  ["Salvadoran", "El Salvador", "SV"],
  ["Samoan", "Samoa", "WS"],
  ["Sammarinese", "San Marino", "SM"],
  ["Sao Tomean", "Sao Tome and Principe", "ST"],
  ["Saudi", "Saudi Arabia", "SA"],
  ["Senegalese", "Senegal", "SN"],
  ["Serbian", "Serbia", "RS"],
  ["Seychellois", "Seychelles", "SC"],
  ["Sierra Leonean", "Sierra Leone", "SL"],
  ["Slovak", "Slovakia", "SK"],
  ["Slovenian", "Slovenia", "SI"],
  ["Solomon Islander", "Solomon Islands", "SB"],
  ["Somali", "Somalia", "SO"],
  ["South African", "South Africa", "ZA"],
  ["South Sudanese", "South Sudan", "SS"],
  ["Spanish", "Spain", "ES"],
  ["Sri Lankan", "Sri Lanka", "LK"],
  ["Sudanese", "Sudan", "SD"],
  ["Surinamese", "Suriname", "SR"],
  ["Swedish", "Sweden", "SE"],
  ["Swiss", "Switzerland", "CH"],
  ["Syrian", "Syria", "SY"],
  ["Taiwanese", "Taiwan", "TW"],
  ["Tajik", "Tajikistan", "TJ"],
  ["Tanzanian", "Tanzania", "TZ"],
  ["Togolese", "Togo", "TG"],
  ["Tongan", "Tonga", "TO"],
  ["Trinidadian", "Trinidad and Tobago", "TT"],
  ["Tunisian", "Tunisia", "TN"],
  ["Turkish", "Türkiye", "TR"],
  ["Turkmen", "Turkmenistan", "TM"],
  ["Tuvaluan", "Tuvalu", "TV"],
  ["Ugandan", "Uganda", "UG"],
  ["Ukrainian", "Ukraine", "UA"],
  ["Uruguayan", "Uruguay", "UY"],
  ["Uzbek", "Uzbekistan", "UZ"],
  ["Vanuatuan", "Vanuatu", "VU"],
  ["Vatican", "Vatican City", "VA"],
  ["Venezuelan", "Venezuela", "VE"],
  ["Vietnamese", "Vietnam", "VN"],
  ["Vincentian", "Saint Vincent and the Grenadines", "VC"],
  ["Yemeni", "Yemen", "YE"],
  ["Zambian", "Zambia", "ZM"],
  ["Zimbabwean", "Zimbabwe", "ZW"],
];

function toRecord(row: NatRow): NationalityRecord {
  return { nationality: row[0], country: row[1], iso2: row[2] };
}

export const NATIONALITY_RECORDS: readonly NationalityRecord[] = [
  ...COMMON_ROWS.map(toRecord),
  ...OTHER_ROWS.map(toRecord),
];

export const COMMON_NATIONALITIES = COMMON_ROWS.map((r) => r[0]);

export const NATIONALITIES: readonly string[] = NATIONALITY_RECORDS.map((r) => r.nationality);

const BY_NATIONALITY = new Map(
  NATIONALITY_RECORDS.map((r) => [r.nationality.toLowerCase(), r] as const),
);
const BY_COUNTRY = new Map(NATIONALITY_RECORDS.map((r) => [r.country.toLowerCase(), r] as const));
const BY_ISO = new Map(NATIONALITY_RECORDS.map((r) => [r.iso2.toLowerCase(), r] as const));

/** Regional-indicator flag. Windows may render the ISO letters; the code is still shown beside it. */
export function flagEmoji(iso2: string): string {
  const cc = iso2.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return "🏳️";
  return String.fromCodePoint(
    0x1f1e6 + cc.charCodeAt(0) - 65,
    0x1f1e6 + cc.charCodeAt(1) - 65,
  );
}

export function lookupNationality(value: string): NationalityRecord | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;
  return BY_NATIONALITY.get(v) ?? BY_COUNTRY.get(v) ?? BY_ISO.get(v) ?? null;
}

export function flagForNationality(value: string): string {
  const hit = lookupNationality(value);
  return hit ? flagEmoji(hit.iso2) : "🏳️";
}

function matchesQuery(
  row: NationalityRecord,
  q: string,
): "nat" | "country" | "word" | "inner" | null {
  const nat = row.nationality.toLowerCase();
  const country = row.country.toLowerCase();
  const iso = row.iso2.toLowerCase();
  if (nat.startsWith(q)) return "nat";
  if (country.startsWith(q) || iso === q || iso.startsWith(q)) return "country";
  const words = `${nat} ${country}`.split(/[\s()'-]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return "word";
  if (nat.includes(q) || country.includes(q) || iso.includes(q)) return "inner";
  return null;
}

/** Empty query lists every nationality (common first). Demonym prefixes rank first. */
export function searchNationalityRecords(query: string, limit = NATIONALITY_RECORDS.length): NationalityRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return NATIONALITY_RECORDS.slice(0, limit);
  const nat: NationalityRecord[] = [];
  const country: NationalityRecord[] = [];
  const word: NationalityRecord[] = [];
  const inner: NationalityRecord[] = [];
  for (const row of NATIONALITY_RECORDS) {
    const band = matchesQuery(row, q);
    if (band === "nat") nat.push(row);
    else if (band === "country") country.push(row);
    else if (band === "word") word.push(row);
    else if (band === "inner") inner.push(row);
  }
  return [...nat, ...country, ...word, ...inner].slice(0, limit);
}

/** Prefix matches first, then word / substring matches; keeps list order inside each band. */
export function searchNationalities(query: string, limit = NATIONALITIES.length): string[] {
  return searchNationalityRecords(query, limit).map((r) => r.nationality);
}

/** Exact list entry for a typed value (demonym, country, or ISO), else the trimmed text as typed. */
export function canonicalNationality(value: string): string {
  const v = value.trim();
  if (!v) return "";
  return lookupNationality(v)?.nationality ?? v;
}
