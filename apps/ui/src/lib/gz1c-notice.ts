export const GZ1C_LEGISLATIVE_STATUS_NOTICE_SL =
  "Stanje zakonodaje (22. 12. 2026): Državni zbor je 22. 12. 2026 potrdil novelo Gradbenega zakona (GZ-1C) za ureditev starejših objektov (starejših od 20 let / pred 1. 1. 2006) in 30-dnevne roke mnenjedajalcev. Novela še čaka na objavo v Uradnem listu RS in sprejem uredbe o nadomestilu (osnutek predvideva okvir 500–25.000 €, delitev 60 % država / 40 % občina). Do takrat veljajo pravila GZ-1 / GZ-1B (rok 31. 12. 2030)."

export const GZ1C_LEGISLATIVE_STATUS_BULLETS_SL: readonly {
  readonly label: string
  readonly text: string
}[] = [
  {
    label: "Potrjena novela (22. 12. 2026):",
    text: "Državni zbor je potrdil novelo Gradbenega zakona (GZ-1C) za ureditev starejših objektov (starejših od 20 let / pred 1. 1. 2006) in 30-dnevne roke mnenjedajalcev.",
  },
  {
    label: "Čaka na objavo in uredbo:",
    text: "Novela še čaka na objavo v Uradnem listu RS in sprejem uredbe o nadomestilu (osnutek predvideva okvir 500–25.000 €, delitev 60 % država / 40 % občina).",
  },
  {
    label: "Veljavna pravila:",
    text: "Do takrat veljajo pravila GZ-1 / GZ-1B (rok 31. 12. 2030).",
  },
] as const
