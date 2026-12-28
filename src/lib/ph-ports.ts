// Curated Philippine port/area reference points used by the Weather module.
// Coordinates are approximate port centres for macro-to-micro weather lookup.

export type PhRegion = "LUZON" | "VISAYAS" | "MINDANAO";

export type PhPort = {
  id: string;
  name: string;
  city: string;
  province: string;
  region: PhRegion;
  latitude: number;
  longitude: number;
};

export const PH_REGIONS: PhRegion[] = ["LUZON", "VISAYAS", "MINDANAO"];

export const PH_REGION_LABELS: Record<PhRegion, string> = {
  LUZON: "Luzon",
  VISAYAS: "Visayas",
  MINDANAO: "Mindanao",
};

export const PH_REGION_BOUNDS: Record<PhRegion, [[number, number], [number, number]]> = {
  // Includes Palawan and the northern Luzon islands.
  LUZON: [
    [8.0, 116.5],
    [21.5, 127.0],
  ],
  VISAYAS: [
    [9.0, 121.5],
    [12.8, 126.5],
  ],
  MINDANAO: [
    [5.0, 121.5],
    [10.2, 127.5],
  ],
};

/** Full Philippine area used for the macro overview map. */
export const PH_MAP_BOUNDS: [[number, number], [number, number]] = [
  [5.0, 116.0],
  [21.0, 128.0],
];

export const PH_PORTS: PhPort[] = [
  // Luzon
  {
    id: "manila",
    name: "Port of Manila",
    city: "Manila",
    province: "Metro Manila",
    region: "LUZON",
    latitude: 14.5833,
    longitude: 120.9667,
  },
  {
    id: "batangas",
    name: "Port of Batangas",
    city: "Batangas City",
    province: "Batangas",
    region: "LUZON",
    latitude: 13.7565,
    longitude: 121.0583,
  },
  {
    id: "subic",
    name: "Subic Bay Port",
    city: "Olongapo",
    province: "Zambales",
    region: "LUZON",
    latitude: 14.7945,
    longitude: 120.2828,
  },
  {
    id: "lucena",
    name: "Port of Lucena",
    city: "Lucena City",
    province: "Quezon",
    region: "LUZON",
    latitude: 13.9333,
    longitude: 121.6167,
  },
  {
    id: "legazpi",
    name: "Port of Legazpi",
    city: "Legazpi City",
    province: "Albay",
    region: "LUZON",
    latitude: 13.1391,
    longitude: 123.7438,
  },
  {
    id: "masbate",
    name: "Port of Masbate",
    city: "Masbate City",
    province: "Masbate",
    region: "LUZON",
    latitude: 12.37,
    longitude: 123.62,
  },
  {
    id: "coron",
    name: "Port of Coron",
    city: "Coron",
    province: "Palawan",
    region: "LUZON",
    latitude: 11.998,
    longitude: 120.204,
  },
  {
    id: "puerto-princesa",
    name: "Port of Puerto Princesa",
    city: "Puerto Princesa",
    province: "Palawan",
    region: "LUZON",
    latitude: 9.74,
    longitude: 118.735,
  },
  // Visayas
  {
    id: "caticlan",
    name: "Caticlan Jetty Port",
    city: "Malay",
    province: "Aklan",
    region: "VISAYAS",
    latitude: 11.925,
    longitude: 121.955,
  },
  {
    id: "iloilo",
    name: "Port of Iloilo",
    city: "Iloilo City",
    province: "Iloilo",
    region: "VISAYAS",
    latitude: 10.694,
    longitude: 122.564,
  },
  {
    id: "bacolod",
    name: "Port of Bacolod",
    city: "Bacolod",
    province: "Negros Occidental",
    region: "VISAYAS",
    latitude: 10.68,
    longitude: 122.95,
  },
  {
    id: "dumaguete",
    name: "Port of Dumaguete",
    city: "Dumaguete",
    province: "Negros Oriental",
    region: "VISAYAS",
    latitude: 9.31,
    longitude: 123.31,
  },
  {
    id: "cebu",
    name: "Port of Cebu",
    city: "Cebu City",
    province: "Cebu",
    region: "VISAYAS",
    latitude: 10.307,
    longitude: 123.918,
  },
  {
    id: "tagbilaran",
    name: "Port of Tagbilaran",
    city: "Tagbilaran",
    province: "Bohol",
    region: "VISAYAS",
    latitude: 9.65,
    longitude: 123.86,
  },
  {
    id: "ormoc",
    name: "Port of Ormoc",
    city: "Ormoc",
    province: "Leyte",
    region: "VISAYAS",
    latitude: 11.005,
    longitude: 124.61,
  },
  {
    id: "tacloban",
    name: "Port of Tacloban",
    city: "Tacloban",
    province: "Leyte",
    region: "VISAYAS",
    latitude: 11.243,
    longitude: 124.999,
  },
  {
    id: "catbalogan",
    name: "Port of Catbalogan",
    city: "Catbalogan",
    province: "Samar",
    region: "VISAYAS",
    latitude: 11.78,
    longitude: 124.89,
  },
  {
    id: "calbayog",
    name: "Port of Calbayog",
    city: "Calbayog",
    province: "Samar",
    region: "VISAYAS",
    latitude: 12.07,
    longitude: 124.6,
  },
  // Mindanao
  {
    id: "surigao",
    name: "Port of Surigao",
    city: "Surigao City",
    province: "Surigao del Norte",
    region: "MINDANAO",
    latitude: 9.79,
    longitude: 125.49,
  },
  {
    id: "butuan",
    name: "Port of Butuan",
    city: "Butuan",
    province: "Agusan del Norte",
    region: "MINDANAO",
    latitude: 8.95,
    longitude: 125.54,
  },
  {
    id: "cagayan-de-oro",
    name: "Port of Cagayan de Oro",
    city: "Cagayan de Oro",
    province: "Misamis Oriental",
    region: "MINDANAO",
    latitude: 8.5,
    longitude: 124.65,
  },
  {
    id: "iligan",
    name: "Port of Iligan",
    city: "Iligan",
    province: "Lanao del Norte",
    region: "MINDANAO",
    latitude: 8.23,
    longitude: 124.24,
  },
  {
    id: "ozamiz",
    name: "Port of Ozamiz",
    city: "Ozamiz",
    province: "Misamis Occidental",
    region: "MINDANAO",
    latitude: 8.15,
    longitude: 123.85,
  },
  {
    id: "pagadian",
    name: "Port of Pagadian",
    city: "Pagadian",
    province: "Zamboanga del Sur",
    region: "MINDANAO",
    latitude: 7.83,
    longitude: 123.44,
  },
  {
    id: "zamboanga",
    name: "Port of Zamboanga",
    city: "Zamboanga City",
    province: "Zamboanga del Sur",
    region: "MINDANAO",
    latitude: 6.904,
    longitude: 122.077,
  },
  {
    id: "davao",
    name: "Port of Davao",
    city: "Davao City",
    province: "Davao del Sur",
    region: "MINDANAO",
    latitude: 7.064,
    longitude: 125.612,
  },
  {
    id: "general-santos",
    name: "Port of General Santos",
    city: "General Santos",
    province: "South Cotabato",
    region: "MINDANAO",
    latitude: 6.104,
    longitude: 125.176,
  },
  {
    id: "cotabato",
    name: "Port of Cotabato",
    city: "Cotabato City",
    province: "Maguindanao",
    region: "MINDANAO",
    latitude: 7.22,
    longitude: 124.24,
  },
];

export function getPhPort(id: string | null | undefined): PhPort | undefined {
  if (!id) return undefined;
  return PH_PORTS.find((port) => port.id === id);
}
