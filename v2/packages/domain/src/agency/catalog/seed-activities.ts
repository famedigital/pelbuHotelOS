/** Curated activity components for day builder. */
export type CatalogActivitySeed = {
  id: string;
  slug: string;
  name: string;
  cityKey: string;
  dzongkhag: string | null;
  description: string;
  entryFeeNu: number;
  photo: string | null;
  durationHoursHint: number | null;
};

export const CATALOG_ACTIVITY_SEEDS: CatalogActivitySeed[] = [
  {
    "id": "act-paro-airport-viewpoint",
    "slug": "paro-airport-viewpoint",
    "name": "Paro Airport Viewpoint",
    "cityKey": "bhutan",
    "dzongkhag": null,
    "description": "Paro Airport Viewpoint. Confirm entry and timing with your guide.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774164536/activities/paro/paro-airport-viewpoint-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-gelephu-entry",
    "slug": "gelephu-entry",
    "name": "Gelephu land entry",
    "cityKey": "phuentsholing",
    "dzongkhag": "Border",
    "description": "Gelephu land entry — southern border crossing; immigration only.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790109146/activities/phuentsholing/entry-phuentsholing-gate.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-paro-airport",
    "slug": "paro-airport",
    "name": "Paro International Airport (PBH)",
    "cityKey": "phuentsholing",
    "dzongkhag": "Border",
    "description": "Paro International Airport (PBH) — Himalayan approach and viewpoint stops; no monument entry fee.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774164536/activities/paro/paro-airport-viewpoint-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-phuentsholing-gate",
    "slug": "phuentsholing-gate",
    "name": "Phuentsholing immigration gate",
    "cityKey": "phuentsholing",
    "dzongkhag": "Border",
    "description": "India–Bhutan immigration gate at Phuentsholing — land entry formalities, not a tourist ticket site.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790109146/activities/phuentsholing/entry-phuentsholing-gate.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-samdrup-jongkhar-entry",
    "slug": "samdrup-jongkhar-entry",
    "name": "Samdrup Jongkhar land entry",
    "cityKey": "phuentsholing",
    "dzongkhag": "Border",
    "description": "Samdrup Jongkhar land entry — south-eastern border crossing; immigration only.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790109146/activities/phuentsholing/entry-phuentsholing-gate.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-bumthang-brewery",
    "slug": "bumthang-brewery",
    "name": "Bumthang Brewery",
    "cityKey": "bumthang",
    "dzongkhag": "Bumthang",
    "description": "Bumthang Brewery in Bumthang. Confirm entry and timing with your guide.",
    "entryFeeNu": 300,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774164289/activities/bumthang/bumthang-brewery-3.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-jambay-lhakhang",
    "slug": "jambay-lhakhang",
    "name": "Jambay Lhakhang",
    "cityKey": "bumthang",
    "dzongkhag": "Bumthang",
    "description": "7th-century temple on the Bumthang plain — site of the famous autumn fire festival.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774164147/activities/bumthang/jambay-lhakhang-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-kurjey-lhakhang",
    "slug": "kurjey-lhakhang",
    "name": "Kurjey Lhakhang",
    "cityKey": "bumthang",
    "dzongkhag": "Bumthang",
    "description": "Kurjey Lhakhang in Bumthang. Confirm entry and timing with your guide.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774164058/activities/bumthang/kurjey-lhakhang-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-ogyen-choling",
    "slug": "ogyen-choling",
    "name": "Ogyen Choling Museum",
    "cityKey": "bumthang",
    "dzongkhag": "Bumthang",
    "description": "Ogyen Choling Museum — noble house and Himalayan cultural collection in Tang valley.",
    "entryFeeNu": 400,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108668/activities/bumthang/bumthang-location.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-wangdicholing",
    "slug": "wangdicholing",
    "name": "Wangdicholing Palace Museum",
    "cityKey": "bumthang",
    "dzongkhag": "Bumthang",
    "description": "Wangdicholing Palace Museum in Jakar — early royal residence exhibits.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108668/activities/bumthang/bumthang-location.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-lamperi-gardens",
    "slug": "lamperi-gardens",
    "name": "Royal Botanical Gardens",
    "cityKey": "thimphu",
    "dzongkhag": "Lamperi",
    "description": "Royal Botanical Park at Lamperi / Dochula corridor — rhododendrons and boardwalks between Thimphu and Punakha.",
    "entryFeeNu": 100,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-chele-la-pass",
    "slug": "chele-la-pass",
    "name": "Chele La Pass",
    "cityKey": "paro",
    "dzongkhag": "Paro",
    "description": "Chele La Pass in Paro. Confirm entry and timing with your guide.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163263/activities/paro/chele-la-pass-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-dungtse",
    "slug": "dungtse",
    "name": "Dungtse / Dumtse Lhakhang",
    "cityKey": "paro",
    "dzongkhag": "Paro",
    "description": "Unusual three-storey circular lhakhang on the Paro valley floor — short stop between town and airport road.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108759/activities/paro/paro-kyichu-lhakhang.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-kyichu",
    "slug": "kyichu",
    "name": "Kyichu Lhakhang",
    "cityKey": "paro",
    "dzongkhag": "Paro",
    "description": "One of Bhutan’s oldest temples, linked to Guru Rinpoche; quiet courtyard and orange trees in Paro valley.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163213/activities/paro/kyichu-lhakhang-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-ta-dzong",
    "slug": "ta-dzong",
    "name": "National Museum (Ta Dzong)",
    "cityKey": "paro",
    "dzongkhag": "Paro",
    "description": "Paro’s round watchtower museum — national collections of thangka, arms, and textiles above Rinpung Dzong.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163327/activities/paro/national-museum-of-bhutan-ta-dzong-1.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-rinpung-dzong",
    "slug": "rinpung-dzong",
    "name": "Paro Rinpung Dzong",
    "cityKey": "paro",
    "dzongkhag": "Paro",
    "description": "Paro’s fortress-monastery at the river confluence — courtyards, murals, and the cantilever bridge approach.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163145/activities/paro/paro-rinpung-dzong-1.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-taktsang",
    "slug": "taktsang",
    "name": "Taktsang (Tiger's Nest)",
    "cityKey": "paro",
    "dzongkhag": "Paro",
    "description": "Cliffside monastery above Paro valley — Bhutan’s iconic hike with prayer flags and pine forest. Allow a half day; ponies available for the lower trail.",
    "entryFeeNu": 1000,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163071/activities/paro/taktsang-palphug-monastery-tigers-nest-1.jpg",
    "durationHoursHint": 5
  },
  {
    "id": "act-crane-centre",
    "slug": "crane-centre",
    "name": "Black-Necked Crane Centre",
    "cityKey": "phobjikha",
    "dzongkhag": "Phobjikha",
    "description": "Black-Necked Crane Information Centre in Phobjikha — winter crane viewing and wetland interpretation.",
    "entryFeeNu": 200,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790109072/activities/phobjikha/phobjikha-valley-by-alicia-warner-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-chimi-lhakhang",
    "slug": "chimi-lhakhang",
    "name": "Chimi Lhakhang",
    "cityKey": "punakha",
    "dzongkhag": "Punakha",
    "description": "Fertility temple of Drukpa Kunley on a hillock above Lobesa — short walk through mustard fields.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163970/activities/punakha/chhimi-lhakhang-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-khamsum",
    "slug": "khamsum",
    "name": "Khamsum Yulley Namgyal Chorten",
    "cityKey": "punakha",
    "dzongkhag": "Punakha",
    "description": "Khamsum Yulley Namgyal Chorten — uphill walk through rice terraces to a chorten with Punakha valley views.",
    "entryFeeNu": 100,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108678/covers/cover-khamsum-yulley.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-punakha-dzong",
    "slug": "punakha-dzong",
    "name": "Punakha Dzong",
    "cityKey": "punakha",
    "dzongkhag": "Punakha",
    "description": "Punakha Dzong at the Pho–Mo Chhu confluence — wedding fortress of Bhutan, best photographed from the cantilever bridge.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163900/activities/punakha/punakha-dzong-1.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-sangchen-nunnery",
    "slug": "sangchen-nunnery",
    "name": "Sangchen Dorji Lhendrup Nunnery",
    "cityKey": "punakha",
    "dzongkhag": "Punakha",
    "description": "Sangchen Dorji Lhendrup Nunnery above Wolakha — modern temple and valley outlook.",
    "entryFeeNu": 200,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108782/activities/punakha/punakha-dzong.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-buddha-dordenma",
    "slug": "buddha-dordenma",
    "name": "Buddha Dordenma",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Giant bronze Buddha above Kuenselphodrang — wide valley views and prayer halls at the base.",
    "entryFeeNu": 300,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163417/activities/thimphu/buddha-dordenma-statue-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-changangkha",
    "slug": "changangkha",
    "name": "Changangkha Lhakhang",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Hilltop temple overlooking Thimphu; popular for infant blessings and valley views.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163779/activities/thimphu/changangkha-lhakhang-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-changyul-park",
    "slug": "changyul-park",
    "name": "Changyul Park",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Urban park along the Wang Chhu — easy walk and picnic pause in Thimphu.",
    "entryFeeNu": 100,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-choki-art",
    "slug": "choki-art",
    "name": "Choki Traditional Art School",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Choki Traditional Art School — student ateliers for painting and crafts in Kabesa.",
    "entryFeeNu": 1000,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108675/activities/bhutan/choki-art-school.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-dochula-pass",
    "slug": "dochula-pass",
    "name": "Dochula Pass",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Dochula Pass in Thimphu. Confirm entry and timing with your guide.",
    "entryFeeNu": 0,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163594/activities/thimphu/dochula-pass-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-folk-heritage",
    "slug": "folk-heritage",
    "name": "Folk Heritage Museum",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Folk Heritage Museum — traditional farmhouse interiors and rural tools in Thimphu.",
    "entryFeeNu": 300,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-traditional-medicine",
    "slug": "traditional-medicine",
    "name": "Institute of Traditional Medicine",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "National Institute of Traditional Medicine — short interpretive visit on Bhutanese healing herbs.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-takin-preserve",
    "slug": "takin-preserve",
    "name": "Motithang Takin Preserve",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Motithang Takin Preserve — see Bhutan’s national animal in a hillside enclosure.",
    "entryFeeNu": 300,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163663/activities/thimphu/motithang-takin-preserve-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-memorial-chorten",
    "slug": "memorial-chorten",
    "name": "National Memorial Chorten",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "White stupa and prayer wheels in central Thimphu — evening circumambulation with locals.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163537/activities/thimphu/memorial-chorten-1.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-postal-museum",
    "slug": "postal-museum",
    "name": "Postal Museum",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Bhutan Postal Museum — stamps, philately, and the story of Himalayan mail.",
    "entryFeeNu": 250,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-textile-academy",
    "slug": "textile-academy",
    "name": "Royal Textile Academy",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Royal Textile Academy — weaving heritage exhibits and boutique in Thimphu.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-serbithang",
    "slug": "serbithang",
    "name": "Serbithang Botanical Park",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Serbithang Botanical Park — landscaped gardens south of Thimphu.",
    "entryFeeNu": 100,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-simply-bhutan",
    "slug": "simply-bhutan",
    "name": "Simply Bhutan",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Living cultural museum — archery, butter tea, and staged village crafts (ticketed experience).",
    "entryFeeNu": 1000,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790109312/brand/thimphu-simply-bhutan.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-simtokha-dzong",
    "slug": "simtokha-dzong",
    "name": "Simtokha Dzong",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Oldest dzong in Bhutan (1629), south of Thimphu — language institute and fortress museum on the Paro road.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163840/activities/thimphu/simtokha-dzong-1.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-tachogang",
    "slug": "tachogang",
    "name": "Tachogang Lhakhang",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Tachog Lhakhang with iron-chain bridges attributed to Drubthob Thangtong Gyalpo — short Paro–Thimphu stop.",
    "entryFeeNu": 300,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/bhutan/tachogang-lhakhang.jpg",
    "durationHoursHint": 1
  },
  {
    "id": "act-tashichho-dzong",
    "slug": "tashichho-dzong",
    "name": "Tashichho Dzong",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Thimphu’s seat of government and monk body — exterior courtyards and evening light along the Wang Chhu.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1774163472/activities/thimphu/tashichho-dzong-1.jpg",
    "durationHoursHint": 1.5
  },
  {
    "id": "act-zorig-chusum-thimphu",
    "slug": "zorig-chusum-thimphu",
    "name": "Zorig Chusum (Painting School)",
    "cityKey": "thimphu",
    "dzongkhag": "Thimphu",
    "description": "Institute of Zorig Chusum — thirteen traditional arts; watch students paint, carve, and sculpt.",
    "entryFeeNu": 500,
    "photo": "https://res.cloudinary.com/dvivq8oji/image/upload/v1790108798/activities/thimphu/simtokha-dzong.jpg",
    "durationHoursHint": 1
  }
 ] as const;
