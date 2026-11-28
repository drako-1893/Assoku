# La fuente del laberinto · Experto

Este documento revela las posiciones y el culpable. En la partida, **Ver solución paso a paso** muestra las deducciones sobre el tablero.

## Recorrido por el jardín

Desde H16, la ruta a la plaza central recorre 66 pasos. Cruza H14–H15 para entrar en Setos Sur, D11–D12 para alcanzar Setos Oeste, E4–F4 para entrar en Setos Norte, L5–L6 para continuar por Setos Este y J8–K8 para llegar a la plaza. Los trayectos entre setos tienen el ancho de una casilla.

## Deducción

1. Joel reserva la fila 12. Karina reserva la fila 11 en Setos Este, entre L11 y N11. Celia toma la columna K y Elisa la M. La estatua de Setos Este deja a Hugo en P6 o P8. Olivia está junto a una jardinera al sur de Karina. La columna K ya está reservada y la distancia de tres columnas a Alba en Setos Oeste deja a Olivia entre D15 y E16.
2. Nicolás está en Entrada, así que él y Olivia se reparten las filas 15 y 16. La cuota de dos personas en Entrada exige que Olivia esté en E16 y deja a Nicolás en H15. La distancia a Olivia reserva la columna B para Alba. Gala está junto a una jardinera en un sector de setos y al norte de Mara. Con las filas 15 y 16 reservadas, Gala solo puede estar en B5, A6 o B7. La columna B la deja en A6. La fila 6 ocupada deja a Hugo en P8.
3. Lidia está junto a una estatua. Mara está a cuatro columnas de ella. Las columnas H, P, E y M ya tienen dueño, lo que descarta L1, D7 e I14 para Lidia. De C8 y J13, la fila de Hugo deja J13. Joel está al sureste de Elisa en la fila 12, así que sus opciones son N12 y O12. Joel es el único que puede cubrir la columna O y queda en O12.
4. Las pistas de Celia y Elisa dejan para ellas las filas 2 y 4. Celia está en K2 o K4 y Elisa en M2 o M4. Junto a la fuente, Félix solo puede usar I7 o I10. Hugo ya cubre la fila 8, Nicolás la columna H y Lidia la columna J. Las casillas de la columna G obligarían a Inés a situarse en la columna A, que Gala ocupa. A seis columnas de Félix, Inés debe usar la columna C. Con las filas 2, 4 y 8 cubiertas o reservadas, Inés queda en C10 y Félix en I7.
5. El resto de las opciones de Bosco junto a una estatua desaparecen con las fichas colocadas. D7 pierde su fila e I14 pierde su columna, así que Bosco queda en L1. Esto deja a Karina en N11. En la fila 5, B5 queda para Alba porque L5 comparte columna con Bosco. La fila 3 debe ser de Darío. Elisa debe estar al sur de él y queda en M4, lo que deja a Celia en K2.
6. Mara está a cuatro columnas de Lidia. La columna N de Karina la deja en la F. Darío es el único que puede ocupar la columna D y queda en D3. La fila 14 deja a Mara en F14. La casilla libre G9 sitúa a Pablo León en la plaza, donde Félix es su único acompañante.

## Posiciones

| Persona | Casilla | Zona |
| --- | --- | --- |
| Alba | B5 | Setos Oeste |
| Bosco | L1 | Setos Norte |
| Celia | K2 | Setos Norte |
| Darío | D3 | Setos Oeste |
| Elisa | M4 | Setos Norte |
| Félix | I7 | Fuente |
| Gala | A6 | Setos Oeste |
| Hugo | P8 | Setos Este |
| Inés | C10 | Setos Oeste |
| Joel | O12 | Setos Este |
| Karina | N11 | Setos Este |
| Lidia | J13 | Setos Sur |
| Mara | F14 | Setos Sur |
| Nicolás | H15 | Entrada |
| Olivia | E16 | Entrada |
| Pablo León | G9 | Fuente |

## Validación

- Una búsqueda exhaustiva desde el plano y las restricciones públicas devolvió una sola distribución. Al retirar la cuota de dos personas en Entrada, la búsqueda encontró al menos dos.
- `python -m app.levels.walkthrough` validó el catálogo y generó 29 tarjetas de deducción directa.
- Una búsqueda de caminos recorrió todas las casillas transitables. Los senderos que rodean la plaza forman un árbol de 100 casillas, con una única ruta desde la entrada a la plaza central.
- En Chrome se comprobaron los rótulos a 320, 390 y 1440 píxeles, las cuatro estatuas, las siete jardineras, sus pistas y el resultado al resolver el tablero.
