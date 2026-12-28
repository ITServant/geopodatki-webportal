export type SlovarCategory =
  | "Kataster in geodezija"
  | "Prostorsko načrtovanje (OPN)"
  | "Vode, narava in varstva"
  | "Zakonodaja in postopki"
  | "Poslovanje in plačila"

export interface SlovarTerm {
  id: string
  term: string
  title: string
  category: SlovarCategory
  summary: string
  example?: string
  relatedLink?: { href: string; label: string }
}

export const SLOVAR_CATEGORIES: readonly SlovarCategory[] = [
  "Kataster in geodezija",
  "Prostorsko načrtovanje (OPN)",
  "Vode, narava in varstva",
  "Zakonodaja in postopki",
  "Poslovanje in plačila",
]

export const SLOVAR_TERMS: readonly SlovarTerm[] = [
  {
    id: "fz",
    term: "FZ",
    title: "Faktor zazidanosti (FZ)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Razmerje med tlorisno površino vseh stavb na gradbeni parceli in celotno površino parcele. Določa, kolikšen odstotek zemljišča sme biti pozidan.",
    example:
      "Pri parceli velikosti 600,00 m² in dovoljenem FZ = 0,35 (35,0 %) sme skupni tloris stavb znašati največ 210,00 m².",
    relatedLink: {
      href: "/vodnik/kako-brati-povzetek",
      label: "Kako brati povzetek parcele",
    },
  },
  {
    id: "fi",
    term: "FI",
    title: "Faktor izrabe (FI)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Razmerje med skupno bruto tlorisno površino (BTP) vseh etaž stavb in površino gradbene parcele. Določa skupno dopustno velikost gradnje po etažah.",
    example:
      "Pri parceli 600,00 m² in dovoljenem FI = 0,70 sme skupna BTP vseh etaž znašati največ 420,00 m².",
    relatedLink: {
      href: "/izracun",
      label: "Izračun donosnosti",
    },
  },
  {
    id: "btp",
    term: "BTP",
    title: "Bruto tlorisna površina (BTP)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Vsota tlorisnih površin vseh nadzemnih in podzemnih etaž stavbe, merjena po zunanjem obrisu obodnih sten. Osnova za izračun faktorja izrabe (FI) in investicijske vrednosti.",
    example: "Pritličje (120,00 m²) + nadstropje (120,00 m²) = 240,00 m² BTP.",
  },
  {
    id: "nrp",
    term: "NRP",
    title: "Namenska raba prostora (NRP)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Pravno določena raba zemljišča v občinskem prostorskem načrtu (OPN), ki pove, ali je zemljišče stavbno (npr. SS, SK), kmetijsko (K1, K2) ali gozdno (G).",
    example:
      "Oznaka SSse pomeni površine za enostanovanjsko gradnjo, K1 pa najboljša kmetijska zemljišča.",
  },
  {
    id: "eup",
    term: "EUP",
    title: "Enota urejanja prostora (EUP)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Prostorsko zaokroženo območje v občinskem prostorskem načrtu, za katero veljajo enotni podrobni prostorski izvedbeni pogoji (odmiki, višina slemena, naklon strehe, FZ, FI).",
    relatedLink: {
      href: "/vodnik/poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
      label: "Kaj preveriti v OPN pred nakupom",
    },
  },
  {
    id: "opn",
    term: "OPN",
    title: "Občinski prostorski načrt (OPN)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Temeljni prostorski akt občine, ki določa namensko rabo zemljišč ter pogoje za gradnjo, urejanje prostora in posege v posamezni enoti urejanja prostora (EUP).",
  },
  {
    id: "oppn",
    term: "OPPN",
    title: "Občinski podrobni prostorski načrt (OPPN)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Podrobnejši prostorski akt za večje ali zahtevnejše soseske, poslovne cone ali območja prenov, ki natančneje določa parcelacijo, ceste in gabarite stavb.",
  },
  {
    id: "gurs-kn",
    term: "GURS KN",
    title: "Kataster nepremičnin (GURS KN)",
    category: "Kataster in geodezija",
    summary:
      "Temeljna državna evidenca o parcelah, mejah, površinah, stavbah in delih stavb v Republiki Sloveniji, ki jo vodi Geodetska uprava Republike Slovenije (GURS).",
    relatedLink: {
      href: "/pravno/viri",
      label: "Viri podatkov in licence",
    },
  },
  {
    id: "zkatn",
    term: "ZKatN",
    title: "Zakon o katastru nepremičnin (ZKatN)",
    category: "Zakonodaja in postopki",
    summary:
      "Zakon, ki ureja vodenje podatkov o parcelah, mejah, stavbah in delih stavb v katastru nepremičnin ter postopke geodetskih storitev (ureditev meje, parcelacija, vpis stavbe).",
  },
  {
    id: "zkgji",
    term: "ZKGJI",
    title: "Zbirni kataster gospodarske javne infrastrukture (ZKGJI)",
    category: "Kataster in geodezija",
    summary:
      "Uradna evidenca omrežij vodovoda, kanalizacije, elektrike, plinovoda, telekomunikacij in javnih cest pri GURS. Služi za informativno oceno bližine komunalnih priključkov in varovalnih pasov.",
  },
  {
    id: "dof025",
    term: "DOF025",
    title: "Digitalni ortofoto posnetek (DOF025)",
    category: "Kataster in geodezija",
    summary:
      "Georeferencirani letalski posnetki Slovenije z ločljivostjo 0,25 m na slikovno piko, ki jih zagotavlja GURS. Omogočajo primerjavo katastrskih meja in tlorisov stavb z dejanskim stanjem v naravi.",
  },
  {
    id: "d96-tm",
    term: "D96/TM",
    title: "Državni koordinatni sistem D96/TM (EPSG:3794)",
    category: "Kataster in geodezija",
    summary:
      "Uradni slovenski ravninski koordinatni sistem v metrih, ki ga uporabljajo geodeti, arhitekti in projektanti v CAD in GIS programih (DXF, GPKG).",
    example:
      "Vse datoteke DXF in GPKG na geopodatki.si so izvožene neposredno v sistemu D96/TM.",
  },
  {
    id: "vvo",
    term: "VVO I–III",
    title: "Vodovarstvena območja (VVO I, II in III)",
    category: "Vode, narava in varstva",
    summary:
      "Varstveni pasovi okoli zajetij pitne vode. V ožjih pasovih (VVO I in II) veljajo stroge omejitve glede ponikanja meteornih vod, greznic in toplotnih črpalk zemlja–voda.",
    relatedLink: {
      href: "/vodnik/poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
      label: "Vodnik za vodovarstvena območja",
    },
  },
  {
    id: "drsv",
    term: "DRSV",
    title: "Direkcija Republike Slovenije za vode (DRSV)",
    category: "Vode, narava in varstva",
    summary:
      "Državni organ, ki vodi opozorilne karte poplav (razredi Q10, Q100 in Q500), priobalna zemljišča po Zakonu o vodah (5,0 m oziroma 15,0 m) ter izdaja vodna soglasja in projektne pogoje.",
  },
  {
    id: "geozs",
    term: "GeoZS",
    title: "Geološki zavod Slovenije (GeoZS) — plazovitost",
    category: "Vode, narava in varstva",
    summary:
      "Javni raziskovalni zavod, ki evidentira terensko preverjene zemeljske in hribinske plazove. Podatek o oddaljenosti najbližjega plazu je ključen pri odločanju za geomehansko poročilo.",
  },
  {
    id: "evrd",
    term: "eVRD",
    title: "Register nepremične kulturne dediščine (eVRD)",
    category: "Vode, narava in varstva",
    summary:
      "Uradna evidenca kulturnih spomenikov, varstvenih območij in vplivnih območij dediščine pri Ministrstvu za kulturo / ZVKD. Pri posegih znotraj teh območij je obvezno kulturno-varstveno soglasje.",
  },
  {
    id: "boniteta",
    term: "Boniteta",
    title: "Boniteta zemljišča",
    category: "Kataster in geodezija",
    summary:
      "Ocena proizvodne sposobnosti zemljišča na lestvici od 1 do 100. Višja boniteta pomeni kakovostnejša kmetijska tla in strožje pogoje pri morebitnem spreminjanju namembnosti.",
  },
  {
    id: "urejena-meja",
    term: "Urejena meja",
    title: "Urejena meja parcele",
    category: "Kataster in geodezija",
    summary:
      "Meja, katere lomne točke so bile v uradnem geodetskem postopku natančno izmerjene na terenu in vpisane v kataster. Neurejena meja ali odstopanje površine nad 1,0 % pogosto zahteva geodetsko ureditev.",
    relatedLink: {
      href: "/vodnik/urejena-meja-in-odstopanje-povrsine",
      label: "Vodnik: Urejena meja",
    },
  },
  {
    id: "gradbena-parcela",
    term: "Gradbena parcela",
    title: "Gradbena parcela (združitev parcel)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Zemljišče, sestavljeno iz ene ali več parcel oziroma njihovih delov, na katerem stoji ali je predvidena stavba z vsemi potrebnimi funkcionalnimi površinami (dostop, parkirišče, zelenica).",
    example:
      "Na zemljevidu lahko združite do 5 sosednjih parcel v enoten pregled.",
  },
  {
    id: "dejanska-raba",
    term: "Dejanska raba",
    title: "Dejanska raba zemljišča",
    category: "Kataster in geodezija",
    summary:
      "Stanje zemljišča v naravi (npr. pozidano zemljišče, dvorišče, travnik, njiva, gozd), za razliko od namenske rabe (NRP), ki določa, kaj je na zemljišču dovoljeno graditi.",
  },
  {
    id: "vcertani-pravokotnik",
    term: "Oranžna črtkana skica",
    title: "Največji včrtani pravokotnik (Oranžna črtkana skica)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Orientacijska skica največjega zasukanega pravokotnika znotraj meja parcele ob upoštevanju informativnega odmika 4,0 m od meje, ki pomaga oceniti uporabnost oblike zemljišča za gradnjo.",
  },
  {
    id: "gz1-150",
    term: "GZ-1 (150. člen)",
    title: "Gradbeni zakon — dovoljenje za objekt daljšega obstoja (150. člen)",
    category: "Zakonodaja in postopki",
    summary:
      "Veljavna določba Gradbenega zakona (GZ-1), ki ureja domnevo izdanega gradbenega in uporabnega dovoljenja za starejše stavbe (zgrajene pred 31. 12. 1967 oziroma enostanovanjske stavbe pred 1. 1. 2003 pod zakonskimi pogoji).",
    relatedLink: {
      href: "/vodnik/legalizacija-gz-1c",
      label: "Pravni okvir legalizacije",
    },
  },
  {
    id: "gz1b",
    term: "GZ-1B",
    title: "Novela Gradbenega zakona (GZ-1B)",
    category: "Zakonodaja in postopki",
    summary:
      "Novela Gradbenega zakona, uveljavljena 1. 11. 2025, ki dopolnjuje dokazna in postopkovna pravila pri ugotavljanju obstoja starejših objektov.",
  },
  {
    id: "gz1c",
    term: "GZ-1C (146.a člen)",
    title: "Novela Gradbenega zakona GZ-1C (146.a člen)",
    category: "Zakonodaja in postopki",
    summary:
      "Veljavna novela Gradbenega zakona (146.a člen), ki ureja izdajo dovoljenja za objekt daljšega obstoja za stavbe in dele stavb, zgrajene pred 1. 1. 2005, ob predložitvi objektivnih dokazil ter plačilu komunalnega prispevka in degradacije. Predhodni 146. člen GZ-1 je bil razveljavljen z odločbo Ustavnega sodišča RS.",
  },
  {
    id: "mnenjedajalci",
    term: "Mnenjedajalci",
    title: "Pristojni mnenjedajalci",
    category: "Zakonodaja in postopki",
    summary:
      "Javni organi in upravljavci infrastrukture (npr. DRSV za vode, ZVKD za dediščino, komunalna podjetja, elektrodistribucija, upravljavec cest), ki izdajajo projektne pogoje in mnenja k gradnji.",
  },
  {
    id: "komunalni-prispevek",
    term: "Komunalni prispevek",
    title: "Komunalni prispevek za opremljanje stavbnega zemljišča",
    category: "Zakonodaja in postopki",
    summary:
      "Enkratna dajatev občini za pokritje stroškov opremljanja stavbnega zemljišča s komunalno infrastrukturo (ceste, vodovod, kanalizacija), ki se plača pred izdajo gradbenega dovoljenja ali legalizacije.",
  },
  {
    id: "ezk",
    term: "eZK",
    title: "Elektronska zemljiška knjiga (eZK)",
    category: "Zakonodaja in postopki",
    summary:
      "Uradna javna knjiga Vrhovnega sodišča RS za vpis lastninske pravice, solastniških deležev, hipotek, služnosti in plomb na nepremičninah. Vpogled je brezplačen s prijavo prek SI-PASS ali digitalnega potrdila.",
    relatedLink: {
      href: "/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk",
      label: "Navodila za vpogled v eZK",
    },
  },
  {
    id: "rpe",
    term: "RPE",
    title: "Register prostorskih enot (RPE)",
    category: "Kataster in geodezija",
    summary:
      "Državna evidenca mej občin, katastrskih občin, naselij, ulic in hišnih številk pri GURS, ki zagotavlja natančno iskanje naslovov in pravilno določitev pristojne občine za vsako parcelo.",
  },
  {
    id: "gerk",
    term: "GERK",
    title: "Grafična enota rabe kmetijskega gospodarstva (MKGP GERK)",
    category: "Kataster in geodezija",
    summary:
      "Evidenca dejanske rabe kmetijskih in gozdnih zemljišč ter digitalnega modela višin, ki ga vodi Ministrstvo za kmetijstvo, gozdarstvo in prehrano (MKGP).",
  },
  {
    id: "upn-qr",
    term: "UPN QR",
    title: "Univerzalni plačilni nalog s kodo QR (UPN QR / EPC QR)",
    category: "Poslovanje in plačila",
    summary:
      "Standardizirani predračun in plačilni nalog s kodo QR (EPC QR) za hitro plačilo prek mobilne banke z nakazilom SEPA na poslovni račun podjetja ECO-VIVO d.o.o.",
    relatedLink: {
      href: "/cenik",
      label: "Cenik in načini plačila",
    },
  },
  {
    id: "kompozitni-indeksi",
    term: "Kompozitni indeksi (0–100)",
    title: "Kompozitni indeksi (0–100)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Trije deterministični indeksi z javno objavljenimi utežmi (Gradbeni potencial, Komunalna opremljenost in dostopnost, Okoljska varnost). Če pokritost vhodnih podatkov pade pod 50 %, se prikaže izrecno opozorilo o nezadostni pokritosti.",
    relatedLink: {
      href: "/vodnik/kompozitni-indeksi-in-odprti-podatki",
      label: "Formule in uteži indeksov",
    },
  },
  {
    id: "izkljucitvene-omejitve",
    term: "Izključitvene omejitve (Knock-out)",
    title: "Izključitvene omejitve (Knock-out)",
    category: "Vode, narava in varstva",
    summary:
      "Samostojna rdeča ali jantarna opozorila za stroge pravne ali naravne ovire (npr. nezazidljiva namenska raba K1/K2/G, brezcestna parcela, VVO I, poplavno območje Q10, varovalni pas ceste, kulturna dediščina eVRD), prikazana ločeno od točkovnih indeksov.",
  },
  {
    id: "preostali-tloris-btp",
    term: "Preostali dovoljeni tloris / BTP",
    title: "Preostali dovoljeni tloris / BTP",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Razlika med največjim dovoljenim tlorisom (površina parcele × FZ max) oziroma BTP (površina parcele × FI max) po OPN in seštevkom obstoječih evidentiranih stavb v katastru stavb.",
  },
  {
    id: "indikativna-trzna-vrednost-etn",
    term: "Indikativna tržna vrednost (ETN)",
    title: "Indikativna tržna vrednost (ETN)",
    category: "Poslovanje in plačila",
    summary:
      "Informativni razpon vrednosti (P25 / mediana / P75 × površina parcele) iz potrjenih realiziranih tržnih poslov GURS ETN (TRZNOST_POSLA = 1; GURS — Splošni pogoji), izračunan le za stavbna zemljišča pri vzorcu n ≥ 5 in prilagojen za poplavne ter naklonske omejitve. GURS najnovejše posle (2025/2026) najprej označi kot 'V preverjanju' (TRZNOST_POSLA = 5), ki v medianah niso vključeni. Ni uradna cenitev po ZUPPS.",
  },
  {
    id: "komunalni-prikljucni-pasovi",
    term: "Komunalna opremljenost in priključni pasovi (ZKGJI)",
    title: "Komunalna opremljenost in priključni pasovi (ZKGJI)",
    category: "Kataster in geodezija",
    summary:
      "Razvrstitev najbližjih javnih vodov (vodovod, kanalizacija, elektrika, plin, cesta) v razdaljne pasove 0–15 m, 15–50 m in > 50 m z okvirno oceno gradbenega priključka. Kadar jedrni vodi presegajo prag, je parcela označena kot komunalno neopremljena.",
  },
  {
    id: "soncni-potencial",
    term: "Sončni potencial (kWp / kWh)",
    title: "Sončni potencial (kWp / kWh)",
    category: "Kataster in geodezija",
    summary:
      "Ocena moči strešne sončne elektrarne (kWp) in letnega donosa električne energije (kWh/leto) na podlagi uporabne površine strehe, sončnega obsevanja (LiDAR/DMR) in ekspozicije terena (GERK).",
  },
  {
    id: "gurs-ren",
    term: "Posplošena vrednost (EV 361 / EMV 128)",
    title: "Množično vrednotenje nepremičnin (EV 361 / EMV 128)",
    category: "Poslovanje in plačila",
    summary:
      "Informativna posplošena vrednost nepremičnine po modelu množičnega vrednotenja GURS (EV 361 in vrednostne cone EMV 128, ZMVN-1, ref. datum 1. 1. 2025). Vrednosti zemljišča in stavbe/dela stavbe prikazujemo ločeno brez seštevanja; podatek ni tržna cena (za to služi ETN) in ni individualna cenitev po ZUPPS.",
  },
  {
    id: "dpn",
    term: "DPN",
    title: "Državni prostorski načrt (DPN)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Državni prostorski akt za prostorske ureditve državnega pomena (npr. avtoceste, železnice, energetski in vodni objekti), za katerega je pristojno Ministrstvo za naravne vire in prostor (MNVP).",
  },
  {
    id: "javni-cestni-stik",
    term: "Javni cestni stik in služnost",
    title: "Neposredni stik z javno cesto (GURS RPE)",
    category: "Kataster in geodezija",
    summary:
      "Preveritev neposrednega mejnega stika parcele z državno ali občinsko javno cesto v evidenci GURS RPE. Kadar parcela nima neposrednega stika z javno cesto, je za gradbeno dovoljenje praviloma potrebna pravica dostopa (služnost).",
  },
  {
    id: "nap-gtfs-jpp",
    term: "Dostopnost JPP (GTFS)",
    title: "Dostopnost javnega potniškega prometa (NAP GTFS)",
    category: "Kataster in geodezija",
    summary:
      "Oddaljenost najbližjega postajališča avtobusnega ali železniškega prometa v minutah hoje in povprečno število dnevnih odhodov iz Nacionalne točke dostopa (NAP).",
  },
  {
    id: "etazna-lastnina-del-stavbe",
    term: "Etažna lastnina / del stavbe",
    title: "Etažna lastnina in del stavbe",
    category: "Kataster in geodezija",
    summary:
      "Lastnina posameznega dela stavbe (stanovanja ali poslovnega prostora) ter solastnina skupnih delov. V GURS katastru nepremičnin se vsak del stavbe vodi z lastno številko dela stavbe in ID znakom.",
  },
  {
    id: "zvetl-funkcionalno-zemljisce",
    term: "ZVEtL",
    title: "Funkcionalno / pripadajoče zemljišče (ZVEtL)",
    category: "Zakonodaja in postopki",
    summary:
      "Zemljišče, ki je bilo namenjeno redni rabi večstanovanjske stavbe (dvorišče, parkirišče, dostop), vendar pri starejših blokih (1945–1991) v katastru ali zemljiški knjigi še ni vpisano kot pripadajoče zemljišče po ZVEtL.",
  },
  {
    id: "etn-evidenca-trga",
    term: "ETN",
    title: "Evidenca trga nepremičnin (ETN)",
    category: "Poslovanje in plačila",
    summary:
      "Javna evidenca dejanskih realiziranih kupoprodajnih in najemnih poslov pri GURS (GURS — Splošni pogoji). Mediane računamo izključno iz potrjenih tržnih poslov (TRZNOST_POSLA = 1) pri pragu n ≥ 5; najnovejši posli s statusom 'V preverjanju' (TRZNOST_POSLA = 5) so izločeni.",
  },
  {
    id: "energetska-izkaznica-ei",
    term: "EI (Energetska izkaznica)",
    title: "Energetska izkaznica stavbe ali dela stavbe (EI)",
    category: "Kataster in geodezija",
    summary:
      "Javna listina s podatki o energijski učinkovitosti stavbe ali posameznega stanovanja (razredi od A1 do G), obvezna pri prodaji ali oddaji v najem.",
  },
  {
    id: "evrd-esd-spomenik",
    term: "eVRD / EŠD",
    title: "eVRD in EŠD (spomenik in vplivno območje)",
    category: "Vode, narava in varstva",
    summary:
      "Evidenčna številka dediščine (EŠD) v registru eVRD/RNPD pri Ministrstvu za kulturo. Razlikuje med razglašenim kulturnim spomenikom (strožji režim in predkupna pravica) ter vplivnim območjem.",
  },
  {
    id: "domneva-150-gz1-vs-gz1c",
    term: "Domneva GD/UD (150. čl. GZ-1)",
    title: "Domneva GD/UD po 150. členu GZ-1 in legalizacija po GZ-1C",
    category: "Zakonodaja in postopki",
    summary:
      "Dva medsebojno izključujoča režima za starejše stavbe brez digitalnega zapisa dovoljenja: domneva izdanega GD/UD (150. čl. GZ-1: pred 31. 12. 1967 oz. enostanovanjske stavbe pred 1. 1. 2003) ali legalizacija objekta daljšega obstoja (146.a čl. GZ-1C: pred 1. 1. 2005).",
  },
  {
    id: "gradbena-parcela-egraditev",
    term: "Gradbena parcela (eGraditev)",
    title: "Gradbena parcela (eGraditev)",
    category: "Prostorsko načrtovanje (OPN)",
    summary:
      "Parcela ali sklop parcel, ki ga investitor določi v postopku eGraditev za potrebe gradnje in redne rabe stavbe. V poročilu se uporabniško izbrane sosednje parcele vedno ločijo od uradne katastrske stavbe.",
  },
  {
    id: "zakonita-predkupna-pravica",
    term: "Zakonita predkupna pravica",
    title: "Zakonita predkupna pravica (ZUreP-3, ZKZ, ZG, ZVKD-1)",
    category: "Zakonodaja in postopki",
    summary:
      "Zakonska obveznost prodajalca, da pred prodajo nepremičnino ponudi upravičencu: občini (ZUreP-3), kmetom/Skladu KZG (ZKZ 23. čl.), RS/ZGS (ZG 47. čl.), Ministrstvu za kulturo (ZVKD-1 62. čl.), RS/MNVP (ZON 87. čl.) ali RS za vodna zemljišča (ZV-1 16. čl.).",
  },
  {
    id: "ev-361-emv-128",
    term: "EV 361 / EMV 128",
    title: "Evidenca vrednotenja (EV 361) in vrednostne cone (EMV 128)",
    category: "Kataster in geodezija",
    summary:
      "Statistični model množičnega vrednotenja GURS po ZMVN-1 na referenčni datum 1. 1. 2025. Ne predstavlja realizirane tržne cene (za to služi ETN) in ni individualna cenitev nepremičnine.",
    relatedLink: {
      href: "/pravno/viri",
      label: "Viri podatkov in omejitve ZMVN-1",
    },
  },
  {
    id: "kn-155-156-124",
    term: "KN 155 / 156 / 124",
    title: "Evidenca omejitev, posebnih režimov in bonitet (KN 155/156/124)",
    category: "Kataster in geodezija",
    summary:
      "Podregistri katastra nepremičnin GURS: KN 155 (omejitve/soglasja), KN 156 (posebni vodni/gozdni režimi) in KN 124 (bonitete zemljišč). Prikaz navaja izključno dejansko stanje evidenc brez pravnih sklepov.",
  },
  {
    id: "zkn-126-zvop-2",
    term: "ZKN 126 / ZVOP-2",
    title: "Varstvo osebnih podatkov lastnikov (ZKN 126 in ZVOP-2)",
    category: "Zakonodaja in postopki",
    summary:
      "V skladu z ZKN 126 in ZVOP-2 portal geopodatki.si ne prikazuje in ne obdeluje osebnih podatkov fizičnih oseb ali samostojnih podjetnikov (s.p.). Lastništvo in bremena preverite v uradni eZK.",
    relatedLink: {
      href: "/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk",
      label: "Zakaj ne prikazujemo lastnikov",
    },
  },
  {
    id: "zjn-3-ujp-b2g",
    term: "ZJN-3 / UJP B2G",
    title:
      "Institucionalni paket (ZJN-3 evidenčno naročilo in UJP B2G e-Račun)",
    category: "Poslovanje in plačila",
    summary:
      "Letna licenca za občine in proračunske uporabnike pod zakonskim pragom naročnika za evidenčno naročilo po ZJN-3, z možnostjo plačila na podlagi naročilnice in e-Računa prek UJP B2G.",
  },
]
