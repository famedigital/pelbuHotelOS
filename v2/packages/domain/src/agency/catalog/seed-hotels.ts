/** Curated Bhutan catalog hotels (Touritinerary MASTER subset). */
export type CatalogHotelSeed = {
  id: string;
  kind: string;
  name: string;
  dzongkhag: string;
  city: string;
  phone: string | null;
  email: string | null;
  url: string | null;
  subtype: string | null;
};

export const CATALOG_HOTEL_SEEDS: CatalogHotelSeed[] = [
  {
    "id": "11111111-1111-4111-8111-111111111111",
    "kind": "hotel",
    "name": "Pelbu Suites",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": null,
    "email": null,
    "url": "https://www.pelbusuites.bt",
    "subtype": "boutique | MAP"
  },
  {
    "id": "7ac25f05-57ec-48ec-a16f-a6b40d759158",
    "kind": "hotel",
    "name": "Central Hotel",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "05252172/177949900",
    "email": "reservation@centralhotelbhutan.com",
    "url": "https://wa.me/97505252172",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "1161b7c3-9ed0-46bb-be3e-0849bdc56aad",
    "kind": "hotel",
    "name": "Hotel Gadhen Namgayling",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "05-251637/38",
    "email": "tsheri.ongchuk@gmail.com",
    "url": "https://wa.me/97505251637",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "4e95ea8d-eb83-4013-a58b-c218090d8f23",
    "kind": "hotel",
    "name": "Alem Hotel & Resort",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "17525363/77376930",
    "email": "alembhutan@gmail.com",
    "url": "https://wa.me/97517525363",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "40441dcd-d136-4439-b43f-22c5c8a9c416",
    "kind": "hotel",
    "name": "Hotel Amochhu View",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "17602917/05253882",
    "email": "kinleytenzin0288@gmail.com",
    "url": "https://wa.me/97517602917",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "6bfa3491-4fcb-4243-a826-02299ef32ef4",
    "kind": "hotel",
    "name": "Hotel Bhutan Ga Me Ga",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "5253064",
    "email": "reservation@bhutangamega.com",
    "url": "https://wa.me/9755253064",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "43211eaf-967a-45b9-bbea-6423069ceb95",
    "kind": "hotel",
    "name": "Hotel Bhutan Home",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "05-253344",
    "email": "hotelbhutanhome@gmail.com",
    "url": "https://wa.me/97505253344",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "0883e41b-72e7-4426-8eb9-d732ce62f6a4",
    "kind": "hotel",
    "name": "Hotel Druk",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "05252427/77190042",
    "email": "druk.phuentsholing@drukhotels.com",
    "url": "https://wa.me/97505252427",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "6e08e46a-e6a3-4d08-be66-727b903fa42e",
    "kind": "hotel",
    "name": "Hotel Lotus Villa",
    "dzongkhag": "Chhukha",
    "city": "Chhukha",
    "phone": "77382518",
    "email": "lotusvilla2022@gmail.com",
    "url": "https://wa.me/97577382518",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "541f35ff-cfde-43c6-a5b2-2d57ac052c15",
    "kind": "hotel",
    "name": "Gangtey Lodge",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "77160666/17160666",
    "email": "gm@gangteylodge.com",
    "url": "https://wa.me/97577160666",
    "subtype": "5-star | luxury | Standard | BB"
  },
  {
    "id": "7451b17b-b2ae-4c19-b4a2-ff4e703183f2",
    "kind": "hotel",
    "name": "ABC Lodge",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": null,
    "email": null,
    "url": null,
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "11aecc1e-86df-4432-93d4-2bff7a60dd94",
    "kind": "hotel",
    "name": "Bhutan Ventures Hospitality Pvt. Ltd (Six Senses)",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "2350775",
    "email": "tshering.phuntsho@sixsenses.com",
    "url": "https://wa.me/9752350775",
    "subtype": "5-star | luxury | Standard | BB"
  },
  {
    "id": "42566abd-732b-4145-8861-7d86e5bfc85e",
    "kind": "hotel",
    "name": "Odiyana Hotel",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "17683664",
    "email": "odiyanahotel@gmail.com",
    "url": "https://wa.me/97517683664",
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "homestay-95",
    "kind": "homestay",
    "name": "Dawa Lham Homestay",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "17845863",
    "email": null,
    "url": "https://wa.me/97517845863",
    "subtype": "DOT certified VHS | 3 rooms | 6 beds"
  },
  {
    "id": "homestay-96",
    "kind": "homestay",
    "name": "Dechen Om Homestay",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "17870644",
    "email": null,
    "url": "https://wa.me/97517870644",
    "subtype": "DOT certified VHS | 2 rooms | 4 beds"
  },
  {
    "id": "homestay-119",
    "kind": "homestay",
    "name": "Dechen Peldon Homestay",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "17527214",
    "email": null,
    "url": "https://wa.me/97517527214",
    "subtype": "DOT certified VHS | 5 rooms | 10 beds"
  },
  {
    "id": "homestay-103",
    "kind": "homestay",
    "name": "Dophu Wangmo Homestay",
    "dzongkhag": "Wangdue Phodrang",
    "city": "Wangdue Phodrang",
    "phone": "17749283",
    "email": null,
    "url": "https://wa.me/97517749283",
    "subtype": "DOT certified VHS | 2 rooms | 4 beds"
  },
  {
    "id": "homestay-76",
    "kind": "homestay",
    "name": "Leki Wangmo Homestay",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "17615212",
    "email": null,
    "url": "https://wa.me/97517615212",
    "subtype": "DOT certified VHS | 4 rooms | 8 beds"
  },
  {
    "id": "homestay-80",
    "kind": "homestay",
    "name": "Namgay Zam Homestay",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "17843335",
    "email": "tenzinom1995@gmail.com",
    "url": "https://wa.me/97517843335",
    "subtype": "DOT certified VHS | 3 rooms | 6 beds"
  },
  {
    "id": "5451b935-632f-464a-83b3-e2d33c6dcfbf",
    "kind": "hotel",
    "name": "Damchen  Riverside Resort",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "584367/17360545",
    "email": "damchenresorts@gmail.com",
    "url": null,
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "0dd0659e-c812-4130-8054-654145e8565d",
    "kind": "hotel",
    "name": "Hotel Classic Wood",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "17336921",
    "email": "hotelclassicwood@gmail.com",
    "url": "https://wa.me/97517336921",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "38ee1e26-ae63-4f13-bc7d-d1be946bf90a",
    "kind": "hotel",
    "name": "Hotel Khuruu Khuruu",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "17315385",
    "email": "hotelkhuruu@gmail.com",
    "url": "https://wa.me/97517315385",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "06bf4676-3090-45ad-a269-415906ed25bc",
    "kind": "hotel",
    "name": "Hotel River Valley",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "02-584736/17114929",
    "email": "hotelrivervalleypunakha@gmail.com",
    "url": "https://wa.me/97502584736",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "76c7a088-d1c3-4b70-8cb8-1543b9a31c6e",
    "kind": "hotel",
    "name": "Hotel Roja ( RJK Hotel)",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "77998403",
    "email": "rjkhotelpunakha@gmail.com",
    "url": "https://wa.me/97577998403",
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "70d7e1b3-b6dd-474f-8fab-67d423e84f0d",
    "kind": "hotel",
    "name": "Hotel Zhusa",
    "dzongkhag": "Punakha",
    "city": "Punakha",
    "phone": "17614064",
    "email": null,
    "url": "https://wa.me/97517614064",
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "homestay-22",
    "kind": "homestay",
    "name": "Namgay Homestay",
    "dzongkhag": "Gasa",
    "city": "Gasa",
    "phone": "17537744",
    "email": null,
    "url": "https://wa.me/97517537744",
    "subtype": "DOT certified VHS | 4 rooms | 8 beds"
  },
  {
    "id": "homestay-28",
    "kind": "homestay",
    "name": "Namgay Wangmo Homestay",
    "dzongkhag": "Haa",
    "city": "Haa",
    "phone": "77448319",
    "email": null,
    "url": "https://wa.me/97577448319",
    "subtype": "DOT certified VHS | 3 rooms | 6 beds"
  },
  {
    "id": "homestay-46",
    "kind": "homestay",
    "name": "Namgay Zam Homestay",
    "dzongkhag": "Lhuentse",
    "city": "Lhuentse",
    "phone": "17788383",
    "email": null,
    "url": "https://wa.me/97517788383",
    "subtype": "DOT certified VHS | 2 rooms | 4 beds"
  },
  {
    "id": "17324e4c-1215-409b-ba9e-ca431d9d5864",
    "kind": "hotel",
    "name": "33 Soksoom Hotel",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "322007/339594",
    "email": "namselinghotel@gmail.com",
    "url": null,
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "37f7febe-1011-4cd0-9956-c3e3ff9c3972",
    "kind": "hotel",
    "name": "Bhutan Boutique Residency",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "17627884",
    "email": "bhutanboutiqueresidency@gmail.com",
    "url": "https://wa.me/97517627884",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "62336314-c0e6-4191-862d-9571049f37ea",
    "kind": "hotel",
    "name": "Bhutan Peaceful Residency & Spa",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "17140222",
    "email": "bhutanpeaceful2022@gmail.com",
    "url": "https://wa.me/97517140222",
    "subtype": "4-star | premium | Standard | BB"
  },
  {
    "id": "4228088f-8fed-4abf-b473-721e9d7c6c0a",
    "kind": "hotel",
    "name": "City Hotel",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "17164142",
    "email": "info@cityhotelthimphu.com",
    "url": "https://wa.me/97517164142",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "203bfc76-b509-438c-8273-9d4433a4d4ed",
    "kind": "hotel",
    "name": "Hotel Amodhara",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "339609/339612",
    "email": "hotelamodhara@gmail.com",
    "url": null,
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "144a532d-695a-469f-b6aa-2049ae66cd14",
    "kind": "hotel",
    "name": "Hotel Bhutan Home",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "17609111",
    "email": "hbhthimphu@gmail.com",
    "url": "https://wa.me/97517609111",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "2d1f82d7-b619-45e8-97c1-08dfbba33c1b",
    "kind": "hotel",
    "name": "Hotel Bhutan Kubera",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "17281728",
    "email": null,
    "url": "https://wa.me/97517281728",
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "73a9faae-5a2b-4cdb-a88b-87e0189b88b5",
    "kind": "hotel",
    "name": "Hotel Changangkha",
    "dzongkhag": "Thimphu",
    "city": "Thimphu",
    "phone": "2333110/17583831",
    "email": "info@hotelchangangkha.com",
    "url": "https://wa.me/9752333110",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "0b026ae8-4659-4720-ba57-9abd0734a878",
    "kind": "hotel",
    "name": "Ananda Resort",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "08276670/77831582",
    "email": "info@anandaresortbhutan.com",
    "url": "https://wa.me/97508276670",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "764d2696-0d99-4164-8f61-d55bccb44ea9",
    "kind": "hotel",
    "name": "Bhuan Venture Hospility Pvt.Ltd (Six Senses)",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "350827/350772",
    "email": "restm.pro-bhutan@sixsenses.com",
    "url": null,
    "subtype": "5-star | luxury | Standard | BB"
  },
  {
    "id": "2b24b3d4-ec49-42a3-ad77-c0e00b92f4a4",
    "kind": "hotel",
    "name": "Bhutan Resort Private Ltd(Amankora Resort)",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "8272333",
    "email": "tnorbu@aman.com",
    "url": "https://wa.me/9758272333",
    "subtype": "5-star | luxury | Standard | BB"
  },
  {
    "id": "0e61a941-7008-4468-928b-31d33328c6de",
    "kind": "hotel",
    "name": "Bhutan Spirit Sanctuary",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "17288066",
    "email": "talent@bhutanspiritsanctuary.com",
    "url": "https://wa.me/97517288066",
    "subtype": "5-star | luxury | Standard | BB"
  },
  {
    "id": "5e3e3f68-6054-4e43-a2e7-d7540fc8f1c3",
    "kind": "hotel",
    "name": "Drukgyel View Hotel",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "17457938",
    "email": "drukgyelviewhotel@gmail.com",
    "url": "https://wa.me/97517457938",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "5470d785-e97b-4bc0-afc6-4a5ac82d8313",
    "kind": "hotel",
    "name": "Gawaling Hotel",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "08-276588/17170768",
    "email": "gawalinghotel1@gmail.com",
    "url": "https://wa.me/97508276588",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "4f780a03-d16b-43b5-baef-19a6a5dc357c",
    "kind": "hotel",
    "name": "Hotel Aari Sangdrup",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "17281847",
    "email": "aarisangdruphotel@gmail.com",
    "url": "https://wa.me/97517281847",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "3a8dae3c-1719-4741-bcca-3e0c3916389c",
    "kind": "hotel",
    "name": "Hotel Always Welcome",
    "dzongkhag": "Paro",
    "city": "Paro",
    "phone": "17170850",
    "email": null,
    "url": "https://wa.me/97517170850",
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "5f5b40ff-8ee7-437e-a37c-dd1b022c1fac",
    "kind": "hotel",
    "name": "Bhutan Resort Private Ltd(Amankora Resort)",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "3631555",
    "email": "cdorji@amanresorts.com",
    "url": "https://wa.me/9753631555",
    "subtype": "5-star | luxury | Standard | BB"
  },
  {
    "id": "73a7ab53-dc27-41b4-a220-74c91efdaea5",
    "kind": "hotel",
    "name": "Chhume Nature Resort",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "3541176/17114837",
    "email": "chumeynatureresort@yahoo.com",
    "url": "https://wa.me/9753541176",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "02463557-f4c8-4b88-893a-e8d50e84b53e",
    "kind": "hotel",
    "name": "Gongkhar Hotel",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "3631288/17671035",
    "email": "gongkharhotel@gmail.com",
    "url": "https://wa.me/9753631288",
    "subtype": "3-star | comfort | Standard | BB"
  },
  {
    "id": "18c363df-b641-4e5a-9d82-1bcb9d44ba14",
    "kind": "hotel",
    "name": "Hotel Jakar View",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "17637241",
    "email": "jakarviewbum@gmail.com",
    "url": "https://wa.me/97517637241",
    "subtype": "3-star | comfort | Standard | BB"
  },
  {
    "id": "3e2e1261-504c-427a-899d-e3e4ffb30ef5",
    "kind": "hotel",
    "name": "Hotel Peling",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "3631579/17734824",
    "email": "info.hotelpeling@gmail.com",
    "url": "https://wa.me/9753631579",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "4ada6241-bce5-4691-962d-e1e8ddde60f3",
    "kind": "hotel",
    "name": "Jakar Village Lodge",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "17171777/631242",
    "email": "jakarvillagelodge@gmail.com",
    "url": "https://wa.me/97517171777",
    "subtype": "3-star | comfort | Standard | BB"
  },
  {
    "id": "153ad99a-ecae-4091-a789-b72d018d938a",
    "kind": "hotel",
    "name": "Leki Guest House",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "17172094",
    "email": null,
    "url": "https://wa.me/97517172094",
    "subtype": "2-star | basic | Standard | BB"
  },
  {
    "id": "19b80b6a-df45-4a5b-baa1-304125cb81ea",
    "kind": "hotel",
    "name": "Mountain Resort",
    "dzongkhag": "Bumthang",
    "city": "Bumthang",
    "phone": "03631225/17670668",
    "email": "mtlodge90@gmail.com",
    "url": "https://wa.me/97503631225",
    "subtype": "3-star | standard | Standard | BB"
  },
  {
    "id": "1f31105d-a936-4cd8-8ccf-de84070765a8",
    "kind": "hotel",
    "name": "Dewaling Hotel",
    "dzongkhag": "Chhukha",
    "city": "Phuentsholing",
    "phone": null,
    "email": null,
    "url": null,
    "subtype": "standard | Standard | BB"
  }
 ] as const;
