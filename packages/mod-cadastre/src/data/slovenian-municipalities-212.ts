import municipalityNeighborsRaw from "./municipality-neighbors.json" with { type: "json" }

export interface Municipality212Record {
  obcinaSifra: string
  obcinaName: string
  slug: string
  isMestna: boolean
  hasDecree: boolean
  decreeTitle: string | null
  uradniListRef: string | null
  responseDays: number
  scopeSummarySl: string
  appliesToNrpGroups: string[]
  exemptsEtaznaLastnina: boolean
}

export function slugifyObcinaName(name: string): string {
  return name
    .toLowerCase()
    .replaceAll("č", "c")
    .replaceAll("š", "s")
    .replaceAll("ž", "z")
    .replaceAll("đ", "d")
    .replaceAll("ć", "c")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
}

interface RawMuniTuple {
  sifra: string
  name: string
  isMestna?: boolean
  decreeTitle?: string
  uradniListRef?: string
  responseDays?: number
  scope?: string
  nrp?: string[]
  exemptsEtazna?: boolean
}

const RAW_212: RawMuniTuple[] = [
  { sifra: "001", name: "Ajdovščina" },
  { sifra: "213", name: "Ankaran" },
  { sifra: "195", name: "Apače" },
  { sifra: "002", name: "Beltinci" },
  { sifra: "148", name: "Benedikt" },
  { sifra: "149", name: "Bistrica ob Sotli" },
  { sifra: "003", name: "Bled" },
  { sifra: "150", name: "Bloke" },
  { sifra: "004", name: "Bohinj" },
  { sifra: "005", name: "Borovnica" },
  { sifra: "006", name: "Bovec" },
  { sifra: "151", name: "Braslovče" },
  { sifra: "007", name: "Brda" },
  { sifra: "008", name: "Brezovica" },
  { sifra: "009", name: "Brežice" },
  { sifra: "152", name: "Cankova" },
  {
    sifra: "011",
    name: "Celje",
    isMestna: true,
    decreeTitle:
      "Odlok o določitvi območja predkupne pravice Mestne občine Celje",
    uradniListRef: "Uradni list RS, št. 68/2018",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na območju EUP mestnega jedra, gospodarskih con in javne infrastrukture.",
    nrp: ["SS", "CU", "CD", "IG", "IP", "PC", "ZS", "ZP"],
    exemptsEtazna: true,
  },
  { sifra: "012", name: "Cerklje na Gorenjskem" },
  { sifra: "013", name: "Cerknica" },
  { sifra: "014", name: "Cerkno" },
  { sifra: "153", name: "Cerkvenjak" },
  { sifra: "196", name: "Cirkulane" },
  { sifra: "015", name: "Črenšovci" },
  { sifra: "016", name: "Črna na Koroškem" },
  { sifra: "017", name: "Črnomelj" },
  { sifra: "018", name: "Destrnik" },
  { sifra: "019", name: "Divača" },
  { sifra: "154", name: "Dobje" },
  { sifra: "020", name: "Dobrepolje" },
  { sifra: "155", name: "Dobrna" },
  { sifra: "021", name: "Dobrova - Polhov Gradec" },
  { sifra: "156", name: "Dobrovnik" },
  { sifra: "022", name: "Dol pri Ljubljani" },
  { sifra: "157", name: "Dolenjske Toplice" },
  { sifra: "023", name: "Domžale" },
  { sifra: "024", name: "Dornava" },
  { sifra: "025", name: "Dravograd" },
  { sifra: "026", name: "Duplek" },
  { sifra: "027", name: "Gorenja vas - Poljane" },
  { sifra: "028", name: "Gorišnica" },
  { sifra: "207", name: "Gorje" },
  { sifra: "029", name: "Gornja Radgona" },
  { sifra: "030", name: "Gornji Grad" },
  { sifra: "031", name: "Gornji Petrovci" },
  { sifra: "158", name: "Grad" },
  { sifra: "032", name: "Grosuplje" },
  { sifra: "159", name: "Hajdina" },
  { sifra: "160", name: "Hoče - Slivnica" },
  { sifra: "161", name: "Hodoš" },
  { sifra: "162", name: "Horjul" },
  { sifra: "034", name: "Hrastnik" },
  { sifra: "035", name: "Hrpelje - Kozina" },
  { sifra: "036", name: "Idrija" },
  { sifra: "037", name: "Ig" },
  { sifra: "038", name: "Ilirska Bistrica" },
  { sifra: "039", name: "Ivančna Gorica" },
  { sifra: "040", name: "Izola" },
  { sifra: "041", name: "Jesenice" },
  { sifra: "163", name: "Jezersko" },
  { sifra: "042", name: "Juršinci" },
  { sifra: "043", name: "Kamnik" },
  { sifra: "044", name: "Kanal ob Soči" },
  { sifra: "045", name: "Kidričevo" },
  { sifra: "046", name: "Kobarid" },
  { sifra: "047", name: "Kobilje" },
  { sifra: "048", name: "Kočevje" },
  { sifra: "049", name: "Komen" },
  { sifra: "164", name: "Komenda" },
  {
    sifra: "050",
    name: "Koper",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Koper",
    uradniListRef: "Uradni list RS, št. 102/2021",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na ureditvenem območju mesta Koper, obalnega pasu in con javne infrastrukture.",
    nrp: ["SS", "CU", "CD", "BT", "IG", "PC", "ZP", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "197", name: "Kostanjevica na Krki" },
  { sifra: "165", name: "Kostel" },
  { sifra: "051", name: "Kozje" },
  {
    sifra: "052",
    name: "Kranj",
    isMestna: true,
    decreeTitle:
      "Odlok o določitvi območij predkupne pravice Mestne občine Kranj",
    uradniListRef: "Uradni list RS, št. 41/2019",
    responseDays: 15,
    scope:
      "Nezazidana in pozidana stavbna zemljišča v starem mestnem jedru ter razvojnih conah MOK.",
    nrp: ["SS", "CU", "CD", "IG", "IP", "PC", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "053", name: "Kranjska Gora" },
  { sifra: "166", name: "Križevci" },
  {
    sifra: "054",
    name: "Krško",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Krško",
    uradniListRef: "Uradni list RS, št. 55/2020",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na območju poselitvenih in gospodarskih con Krško–Leskovec.",
    nrp: ["SS", "SK", "CU", "IG", "IP", "PC"],
    exemptsEtazna: true,
  },
  { sifra: "055", name: "Kungota" },
  { sifra: "056", name: "Kuzma" },
  { sifra: "057", name: "Laško" },
  { sifra: "058", name: "Lenart" },
  { sifra: "059", name: "Lendava" },
  { sifra: "060", name: "Litija" },
  {
    sifra: "061",
    name: "Ljubljana",
    isMestna: true,
    decreeTitle:
      "Odlok o določitvi območja predkupne pravice Mestne občine Ljubljana",
    uradniListRef: "Uradni list RS, št. 25/2019 in 118/2022",
    responseDays: 15,
    scope:
      "Velja na celotnem ureditvenem območju poselitve MOL za stavbna, prometna in zelena zemljišča; etažna lastnina je praviloma izvzeta (ZUreP-3).",
    nrp: ["SS", "CU", "CD", "IG", "IP", "PC", "ZP", "ZS", "ZD"],
    exemptsEtazna: true,
  },
  { sifra: "062", name: "Ljubno" },
  { sifra: "063", name: "Ljutomer" },
  { sifra: "208", name: "Log - Dragomer" },
  { sifra: "064", name: "Logatec" },
  { sifra: "065", name: "Loška dolina" },
  { sifra: "066", name: "Loški Potok" },
  { sifra: "167", name: "Lovrenc na Pohorju" },
  { sifra: "067", name: "Luče" },
  { sifra: "068", name: "Lukovica" },
  { sifra: "069", name: "Majšperk" },
  { sifra: "198", name: "Makole" },
  {
    sifra: "070",
    name: "Maribor",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Maribor",
    uradniListRef: "MUV Maribor, št. 14/2019",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na območjih centralnih dejavnosti, javne infrastrukture in zelenih površin MOM.",
    nrp: ["SS", "CU", "CD", "IG", "IP", "PC", "ZP", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "168", name: "Markovci" },
  { sifra: "071", name: "Medvode" },
  { sifra: "072", name: "Mengeš" },
  { sifra: "073", name: "Metlika" },
  { sifra: "074", name: "Mežica" },
  { sifra: "169", name: "Miklavž na Dravskem polju" },
  { sifra: "075", name: "Miren - Kostanjevica" },
  { sifra: "212", name: "Mirna" },
  { sifra: "170", name: "Mirna Peč" },
  { sifra: "076", name: "Mislinja" },
  { sifra: "199", name: "Mokronog - Trebelno" },
  { sifra: "077", name: "Moravče" },
  { sifra: "078", name: "Moravske Toplice" },
  { sifra: "079", name: "Mozirje" },
  {
    sifra: "080",
    name: "Murska Sobota",
    isMestna: true,
    decreeTitle:
      "Odlok o določitvi območij predkupne pravice Mestne občine Murska Sobota",
    uradniListRef: "Uradni list RS, št. 74/2020",
    responseDays: 15,
    scope:
      "Stavbna zemljišča v območju mesta Murska Sobota, gospodarskih con in prometne infrastrukture.",
    nrp: ["SS", "CU", "IG", "IP", "PC", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "081", name: "Muta" },
  { sifra: "082", name: "Naklo" },
  { sifra: "083", name: "Nazarje" },
  {
    sifra: "084",
    name: "Nova Gorica",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Nova Gorica",
    uradniListRef: "Uradni list RS, št. 33/2020",
    responseDays: 15,
    scope:
      "Stavbna in infrastrukturna zemljišča v urbanem območju Nove Gorice in Solkana.",
    nrp: ["SS", "CU", "CD", "IG", "PC", "ZP"],
    exemptsEtazna: true,
  },
  {
    sifra: "085",
    name: "Novo mesto",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Novo mesto",
    uradniListRef: "Uradni list RS, št. 51/2019",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na območju mestnega jedra, gospodarskih con in prometnic MONM.",
    nrp: ["SS", "CU", "CD", "IG", "IP", "PC", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "086", name: "Odranci" },
  { sifra: "171", name: "Oplotnica" },
  { sifra: "087", name: "Ormož" },
  { sifra: "088", name: "Osilnica" },
  { sifra: "089", name: "Pesnica" },
  { sifra: "090", name: "Piran" },
  { sifra: "091", name: "Pivka" },
  { sifra: "092", name: "Podčetrtek" },
  { sifra: "172", name: "Podlehnik" },
  { sifra: "093", name: "Podvelka" },
  { sifra: "200", name: "Poljčane" },
  { sifra: "173", name: "Polzela" },
  { sifra: "094", name: "Postojna" },
  { sifra: "174", name: "Prebold" },
  { sifra: "095", name: "Preddvor" },
  { sifra: "175", name: "Prevalje" },
  {
    sifra: "096",
    name: "Ptuj",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Ptuj",
    uradniListRef: "Uradni list RS, št. 28/2020",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na območju starega mestnega jedra Ptuja in con javnega interesa.",
    nrp: ["SS", "CU", "CD", "IG", "PC", "ZP"],
    exemptsEtazna: true,
  },
  { sifra: "097", name: "Puconci" },
  { sifra: "098", name: "Rače - Fram" },
  { sifra: "099", name: "Radeče" },
  { sifra: "100", name: "Radenci" },
  { sifra: "101", name: "Radlje ob Dravi" },
  { sifra: "102", name: "Radovljica" },
  { sifra: "176", name: "Ravne na Koroškem" },
  { sifra: "177", name: "Razkrižje" },
  { sifra: "209", name: "Rečica ob Savinji" },
  { sifra: "201", name: "Renče - Vogrsko" },
  { sifra: "103", name: "Ribnica" },
  { sifra: "178", name: "Ribnica na Pohorju" },
  { sifra: "104", name: "Rogaška Slatina" },
  { sifra: "105", name: "Rogašovci" },
  { sifra: "106", name: "Rogatec" },
  { sifra: "107", name: "Ruše" },
  { sifra: "033", name: "Šalovci" },
  { sifra: "179", name: "Selnica ob Dravi" },
  { sifra: "108", name: "Semič" },
  { sifra: "180", name: "Sevnica" },
  { sifra: "109", name: "Sežana" },
  {
    sifra: "110",
    name: "Slovenj Gradec",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Slovenj Gradec",
    uradniListRef: "Uradni list RS, št. 61/2019",
    responseDays: 15,
    scope:
      "Stavbna zemljišča v urbanem središču Slovenj Gradca in območjih gospodarskih con.",
    nrp: ["SS", "CU", "IG", "PC", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "111", name: "Slovenska Bistrica" },
  { sifra: "112", name: "Slovenske Konjice" },
  { sifra: "181", name: "Sodražica" },
  { sifra: "182", name: "Solčava" },
  { sifra: "202", name: "Središče ob Dravi" },
  { sifra: "113", name: "Starše" },
  { sifra: "203", name: "Straža" },
  { sifra: "183", name: "Sveta Ana" },
  { sifra: "204", name: "Sveta Trojica v Slovenskih goricah" },
  { sifra: "184", name: "Sveti Andraž v Slovenskih goricah" },
  { sifra: "114", name: "Sveti Jurij ob Ščavnici" },
  { sifra: "210", name: "Sveti Jurij v Slovenskih goricah" },
  { sifra: "205", name: "Sveti Tomaž" },
  { sifra: "115", name: "Šempeter - Vrtojba" },
  { sifra: "116", name: "Šenčur" },
  { sifra: "117", name: "Šentilj" },
  { sifra: "118", name: "Šentjernej" },
  { sifra: "119", name: "Šentjur" },
  { sifra: "211", name: "Šentrupert" },
  { sifra: "120", name: "Škocjan" },
  { sifra: "121", name: "Škofja Loka" },
  { sifra: "122", name: "Škofljica" },
  { sifra: "123", name: "Šmarje pri Jelšah" },
  { sifra: "206", name: "Šmarješke Toplice" },
  { sifra: "124", name: "Šmartno ob Paki" },
  { sifra: "194", name: "Šmartno pri Litiji" },
  { sifra: "125", name: "Šoštanj" },
  { sifra: "126", name: "Štore" },
  { sifra: "185", name: "Tabor" },
  { sifra: "127", name: "Tišina" },
  { sifra: "128", name: "Tolmin" },
  { sifra: "129", name: "Trbovlje" },
  { sifra: "130", name: "Trebnje" },
  { sifra: "186", name: "Trnovska vas" },
  { sifra: "131", name: "Trzin" },
  { sifra: "132", name: "Tržič" },
  { sifra: "187", name: "Turnišče" },
  {
    sifra: "133",
    name: "Velenje",
    isMestna: true,
    decreeTitle: "Odlok o predkupni pravici Mestne občine Velenje",
    uradniListRef: "Uradni list RS, št. 49/2020",
    responseDays: 15,
    scope:
      "Stavbna zemljišča na poselitvenem območju Velenja in conah za javno infrastrukturo.",
    nrp: ["SS", "CU", "CD", "IG", "PC", "ZS"],
    exemptsEtazna: true,
  },
  { sifra: "188", name: "Velika Polana" },
  { sifra: "134", name: "Velike Lašče" },
  { sifra: "189", name: "Veržej" },
  { sifra: "135", name: "Videm" },
  { sifra: "136", name: "Vipava" },
  { sifra: "137", name: "Vitanje" },
  { sifra: "138", name: "Vodice" },
  { sifra: "139", name: "Vojnik" },
  { sifra: "190", name: "Vransko" },
  { sifra: "140", name: "Vrhnika" },
  { sifra: "141", name: "Vuzenica" },
  { sifra: "142", name: "Zagorje ob Savi" },
  { sifra: "143", name: "Zavrč" },
  { sifra: "144", name: "Zreče" },
  { sifra: "191", name: "Žalec" },
  { sifra: "145", name: "Železniki" },
  { sifra: "192", name: "Žetale" },
  { sifra: "146", name: "Žiri" },
  { sifra: "193", name: "Žirovnica" },
  { sifra: "147", name: "Žužemberk" },
]

export const SLOVENIAN_MUNICIPALITIES_212: readonly Municipality212Record[] =
  RAW_212.map((m) => ({
    obcinaSifra: m.sifra,
    obcinaName: m.name,
    slug: slugifyObcinaName(m.name),
    isMestna: m.isMestna === true,
    hasDecree: Boolean(m.decreeTitle),
    decreeTitle: m.decreeTitle ?? null,
    uradniListRef: m.uradniListRef ?? null,
    responseDays: m.responseDays ?? 15,
    scopeSummarySl:
      m.scope ??
      `Preverba občinskega odloka o predkupni pravici po 199.–201. čl. ZUreP-3 za občino ${m.name} (velja, če je občina sprejela odlok).`,
    appliesToNrpGroups: m.nrp ?? ["SS", "SK", "CU", "IG", "PC"],
    exemptsEtaznaLastnina: m.exemptsEtazna ?? true,
  }))

export const MUNICIPALITY_NEIGHBORS: Readonly<
  Record<string, readonly string[]>
> = municipalityNeighborsRaw

export function getMunicipalityNeighborSlugs(
  slug: string
): readonly string[] | null {
  const entry = MUNICIPALITY_NEIGHBORS[slug]

  return Array.isArray(entry) && entry.length > 0 ? entry : null
}

export function findMunicipalityBySlugOrName(
  slugOrName: string
): Municipality212Record | null {
  const norm = slugifyObcinaName(slugOrName)

  return (
    SLOVENIAN_MUNICIPALITIES_212.find(
      (m) =>
        m.slug === norm ||
        m.obcinaName.toLowerCase() === slugOrName.trim().toLowerCase()
    ) ?? null
  )
}
