// ─────────────────────────────────────────────────────────────────────────────
//  LLISTA D'EXERCICIS
//  Per afegir un exercici nou, copia un bloc i canvia'n els valors.
//  L'ORDRE importa: ha de ser el mateix amb què es va generar targets.mind.
//  Si canvies l'ordre o les imatges, torna a generar targets.mind
//  (pàgina configuracio.html).
// ─────────────────────────────────────────────────────────────────────────────
//
//  model       → fitxer .glb exportat de SolidWorks (amb l'estudi de moviment)
//  marcador    → imatge que el mòbil ha de reconèixer (la figura de l'enunciat)
//  origenPx    → píxel [x, y] de la imatge on cau l'ORIGEN del model de
//                SolidWorks (normalment una articulació fixa a terra).
//                Qualsevol editor d'imatges (Paint) et mostra les coordenades.
//  pxPerMetre  → escala: píxels de la imatge / metres del model. Mesura a la
//                imatge la distància entre dos suports fixos i divideix-la pel
//                seu valor al model, en metres.
//  girGraus    → gir opcional del model sobre la imatge (normalment 0).
//  elevacio    → separació del model sobre el paper (en amplades d'imatge).
//  animacio    → (opcional) quin estudi de moviment es mostra si n'hi ha més
//                d'un: 0 = el primer, 1 = el segon...

export const EXERCICIS = [
  {
    titol: 'Exercici 1',
    model: 'exercici_1.glb',
    marcador: 'exercici_1.jpeg',
    // O = (840, 857). Guia R a 632 px d'O ↔ 0,0985 m al model.
    origenPx: [840, 857],
    pxPerMetre: 6421,
    girGraus: 0,
    elevacio: 0.003,
  },
  {
    titol: 'Exercici 2',
    model: 'exercici_2.glb',
    marcador: 'exercici_2.jpeg',
    // C = (210, 788), O = (669, 788): 458 px ↔ 0,08 m.
    origenPx: [210, 788],
    pxPerMetre: 5730,
    girGraus: 0,
    elevacio: 0.003,
  },
  {
    titol: 'Exercici 4',
    model: 'exercici_4.glb',
    marcador: 'exercici_4.jpeg',
    // O = (1021, 732), A = (1826, 732): d = 805 px ↔ 0,36 m.
    origenPx: [1021, 732],
    pxPerMetre: 2236,
    girGraus: 0,
    elevacio: 0.003,
  },
  {
    titol: 'Exercici 6',
    model: 'exercici_6.glb',
    marcador: 'exercici_6.jpeg',
    // O2 = (1678, 719), O1 = (1881, 202): d2 = 203 px ↔ 0,045 m; d1 = 517 px ↔ 0,115 m.
    origenPx: [1678, 719],
    pxPerMetre: 4500,
    girGraus: 0,
    elevacio: 0.003,
  },
  {
    titol: 'Exercici 7',
    model: 'exercici_7.glb',
    marcador: 'exercici_7.jpeg',
    // O1 = (1903, 440), O = (1229, 440): d1 = 674 px ↔ 0,6 m. O2 = (1769, 170).
    origenPx: [1903, 440],
    pxPerMetre: 1123,
    girGraus: 0,
    elevacio: 0.003,
  },
  {
    titol: 'Exercici 9',
    model: 'exercici_9.glb',
    marcador: 'exercici_9.jpeg',
    // O = (1436, 632). O–S = 226 px ↔ l2 = 0,2 m; S–R' = 179 px ↔ l3 = 0,16 m.
    origenPx: [1436, 632],
    pxPerMetre: 1123,
    girGraus: 0,
    elevacio: 0.003,
    animacio: 0, // aquest model té dos estudis de moviment: 0 (20 s) o 1 (10 s)
  },
];
