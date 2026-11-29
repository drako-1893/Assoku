# Guía de recursos visuales de Assoku

Aplica esta guía a objetos del tablero, texturas, ropa, accesorios, portadas, mapas e ilustraciones de hallazgos de cualquier nivel o caso. Para la lógica, la geometría y las pistas, consulta [LevelCreatorRules.md](LevelCreatorRules.md).

## Elegir referencias

1. Abre **Recursos** (`/resources`) y compara el encargo con dos o tres piezas existentes de la misma clase. Reutiliza un recurso si ya representa el objeto o material que necesita el nivel. Si creas uno, toma como referencia el SVG y su aspecto en un tablero real.
2. Anota la huella, si se puede colocar una ficha encima y el rasgo que el jugador reconocerá al leer la pista. Por ejemplo, la plataforma distingue a una báscula y el respaldo distingue a un banco de un taburete.
3. Expresa la ambientación con materiales, formas y colores propios del lugar. El ferrocarril puede usar madera cálida, cuero granate, latón e hierro gris azulado dentro del mismo lenguaje gráfico que una oficina o una estación orbital.

## Objetos del tablero

- Usa el **picado del catálogo**. Dibuja primero la planta o superficie superior. Añade un canto corto hacia abajo, con un tono más oscuro, para comunicar altura. Un círculo horizontal se ve como una elipse. En un objeto apoyado contra una pared, muestra también su base, repisa o herrajes superiores. Para una pieza plana sobre el suelo, basta la vista cenital.
- Compara [caja](web/resources/caja.svg), [banco de trabajo](web/resources/banco-trabajo.svg) y [taburete](web/resources/taburete.svg). Sus contornos redondeados, colores planos, sombras compactas y detalles selectivos dan una escala común. En estos SVG, el contorno suele ser `#392a3c` de aproximadamente 1.35–1.5 unidades y los detalles interiores rondan 0.8–1 unidad. Usa esos valores como punto de partida para piezas comparables.
- Usa `viewBox="0 0 32 32"` para una pieza de 1 × 1 y múltiplos por eje en proporción a su huella. Una pieza de dos casillas de ancho por una de alto usa `0 0 64 32`. Deja margen para trazos y sombra. Mantén el rasgo identificador dentro de la huella, incluso en un asiento cuando una ficha lo cubra parcialmente.
- Para una variante modular, revisa un SVG del mismo tipo y el tratamiento de `data-modular-inset` y `data-modular-layer` en [scenery.js](web/static/js/shared/scenery.js). Prueba una huella alternativa en el tablero y verifica el perímetro y la continuidad de las uniones.
- Guarda el SVG en `web/resources/<id>.svg`, con ID en kebab-case. Registra su nombre, papel y huella en `assetRooms` de [scenery.json](web/static/data/scenery.json). Indica `clueLabel` con el artículo cuando el objeto sirva de referencia. Respeta los símbolos correspondientes de `tiles` y comprueba la pieza en **Recursos**. La vista previa de una temática nueva se configura en [resources.js](web/static/js/pages/resources.js).

## Texturas de suelo

- Dibuja el material en planta, con un motivo que se repita en ambos ejes. Parte de `viewBox="0 0 32 32"`. Revisa [madera](web/resources/suelo-madera.svg) para tablas y vetas, y [aleación orbital](web/resources/suelo-aleacion-orbital.svg) para juntas y paneles.
- Haz coincidir el color y la posición de los elementos que cruzan un borde con su continuación en el borde opuesto. Si una junta coincide con la cuadrícula, controla su grosor y contraste para que la unión no parezca una pared. Comprueba la muestra de 3 × 3 en **Recursos → Texturas**.
- Da prioridad visual a fichas, contornos de sala y objetos de pista. Usa variaciones tonales pequeñas y detalles espaciados. Comprueba la textura con el color real de la sala y en los temas claro y oscuro. Si el material necesita ajustar su intensidad, usa el tratamiento de `--floor-texture-strength` en [scenery.css](web/static/css/scenery.css).
- Guarda `web/resources/suelo-<id>.svg`. Añade el ID y el color base a `floorTextures` en [scenery.json](web/static/data/scenery.json) y añade el ID a `Room.floor` en [models.py](app/levels/models.py). El nivel elige el material en `floor` y puede teñirlo mediante el `color` de la sala.

## Vestimenta y accesorios

- Usa el encuadre frontal de los retratos y conserva su `viewBox="0 0 120 140"`. Las capas se componen en orden de busto, ropa, pelo y accesorio. Parte de [la chaqueta de capitán](web/resources/personajes/outfit-capitania.svg) o [el traje del novio](web/resources/personajes/outfit-novio.svg) para alinear cuello, hombros y borde inferior. El contorno de esas prendas usa `#30232d` a 2.4 unidades.
- Para sombreros, cascos y otros accesorios sobre el pelo, alinea la pieza con la cabeza y comprueba la lectura de ojos, cejas y boca. Un visor translúcido puede usar un `fill-opacity` bajo, como el [casco orbital ámbar](web/resources/personajes/helmet-orbital-ambar.svg). Previsualiza las combinaciones con los bustos y peinados que usará el reparto, tanto en la ficha pequeña como en el retrato.
- Guarda `outfit-<id>.svg` o `helmet-<id>.svg` en `web/resources/personajes/` con un `<title>` en español. En el participante usa `"outfit": "<id>"` o `"helmet": "<id>"`. Comprueba la composición en **Recursos → Trajes y cascos** y en el nivel. Reinicia el servidor de previsualización después de editar las capas para regenerar los símbolos de retrato.

## Portadas, mapas e indicios

- Elige una portada que represente algo visible en el tablero. Comprueba que la silueta siga siendo legible en el catálogo y en el mapa del caso.
- Para un mapa de selección, conserva la vista en planta y alinea las zonas pulsables con las secciones reconocibles. El tren y el barco se identifican por su contorno visto desde arriba. Verifica el desplazamiento horizontal si el plano supera el ancho de un móvil.
- Para un hallazgo, toma como referencia las ilustraciones de `web/static/evidence/` y su `viewBox="0 0 144 128"`. Un documento puede dibujarse inclinado sobre el plano. Un objeto puede mostrar más material y detalle que su equivalente en la cuadrícula. Mantén sellos, números y marcas legibles a tamaño de modal. Si añades un tipo, regístralo en `SceneEvidence` y comprueba que el texto del hallazgo comunique el dato esencial.

## Revisión antes de publicar

- Abre **Recursos** y el tablero real en Chromium a escala de escritorio y móvil. Compara los objetos nuevos con los de referencia, y revisa la cuadrícula y las pistas con fichas colocadas y sin ellas.
- Pasa por la portada, el mapa y el modal de hallazgo si el nivel los usa. Comprueba que la ilustración se revele en el paso previsto.
- Reinicia la previsualización si el navegador sigue cargando SVG o CSS con una versión anterior. Comprueba que el catálogo y el tablero soliciten los nuevos recursos.
- Ejecuta `python -m app.levels.walkthrough` y `npm test` cuando incorpores los recursos a un nivel. Documenta sus IDs en la sección temática de [LevelCreatorRules.md](LevelCreatorRules.md).
