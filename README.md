# Nesting de láminas (PWA)

Aplicación web para calcular cuántas láminas necesitas para cortar un conjunto de piezas DXF. Corre completamente en el navegador: no hay servidor ni instalación.

## Flujo

1. **Selecciona la unidad de trabajo** (mm o pulgadas) antes de cargar archivos. La misma unidad se aplica a todos los DXF y a todas las medidas de lámina; no se mezclan unidades dentro de un cálculo.
2. **Selecciona los DXF** a nestear (se listan por nombre).
3. **Asigna a cada pieza** cantidad, material y calibre.
4. **Define los tipos de lámina**: material, calibre, ancho, alto, margen, gap y rotaciones (0° y 90°, o 0°, 45° y 90°). Puedes agregar varios tipos. Cada pieza solo se acomoda en las láminas de su mismo material y calibre.
5. **Calcula** desde el apartado de láminas. El resultado muestra cuántas láminas se usan de cada tipo, su aprovechamiento y un dibujo de cada lámina.
6. En resultados puedes **guardar el PDF** o **exportar el nesting a DXF** (contornos de lámina, piezas y recortes interiores) sin borrar el cálculo. **Crear nuevo cálculo** limpia los datos de la sesión.

## Nesting de perfiles

El segundo módulo realiza optimización de corte unidimensional para perfiles comerciales. Es independiente del lector DXF y del motor de nesting de láminas.

1. En la pantalla inicial selecciona **Nesting de perfiles**.
2. Captura el proyecto, el nombre del ensamble, quién elaboró el cálculo y la unidad de trabajo (m, mm o pulgadas). Estos datos también aparecen en el reporte PDF.
3. Agrega un tipo de perfil por cada combinación de familia, material, sección y longitud comercial. El material tiene opciones frecuentes y la lista de secciones se filtra según el tipo seleccionado; puedes escribir una opción personalizada.
4. Define el largo de barra, kerf de sierra, despunte inicial/final y la lista de piezas con longitud y cantidad.
5. Calcula para obtener las barras requeridas, el diagrama de cada barra, el sobrante, el aprovechamiento y el PDF.

### Criterios del cálculo de perfiles

- Las longitudes se convierten a milímetros internamente.
- Se descuenta una pasada de kerf por cada pieza. Los despuntes se capturan como longitud total perdida por extremo, incluyendo el kerf de esa operación.
- La optimización parte de **Best Fit Decreasing (BFD)** y, para lotes de hasta 16 cortes, realiza una búsqueda acotada que puede reducir el número de barras. La búsqueda tiene un límite de exploración y no garantiza el óptimo global en todos los casos.
- El sobrante final se reporta por separado; no se clasifica automáticamente como chatarra ni se suma al kerf.
- El módulo permite registrar la longitud comercial principal y, opcionalmente, longitudes alternativas separadas por punto y coma. Compara varias estrategias que minimizan la longitud total comprada; no garantiza óptimo global.
- Los retazos se clasifican mediante un umbral de longitud recuperable editable. No se calcula el costo del material ni la geometría de la sección.
- Los datos permanecen en memoria durante la sesión, igual que los datos del módulo de láminas.

## Entrada DXF

- Unidades: milímetros o pulgadas, seleccionadas globalmente antes de cargar archivos. Las medidas de lámina, margen y gap deben capturarse en esa misma unidad.
- El DXF exportado declara la unidad seleccionada en `$INSUNITS` y separa las láminas en el eje X.
- Se leen LINE, LWPOLYLINE, POLYLINE, CIRCLE y ARC. Las entidades en la capa `BEND` se ignoran. Las entidades SPLINE/ELLIPSE/HATCH/INSERT/REGION/SOLID no interpretadas se rechazan: exporta contornos como líneas/arcos/polilíneas.
- Cuando el DXF declara `$INSUNITS` con pulgadas o milímetros, se verifica que coincida con la unidad del proyecto. Archivos sin declaración requieren revisión manual.
- Cada archivo debe contener una sola pieza.
- Los barrenos y recortes interiores se detectan, se descuentan del área y se representan en la vista previa, el PDF y el DXF. **Por seguridad, el motor no acomoda otras piezas dentro de estos huecos**: comprueba colisiones contra el contorno exterior.

Limitaciones de la versión 1:
- Los arcos **bulge** de LWPOLYLINE y POLYLINE se aproximan adaptativamente con una tolerancia nominal de 0.002 unidades DXF. Los arcos ARC/CIRCLE también usan segmentos adaptativos. No es un posprocesador CNC.
- El motor compara estrategias poligonales y **MaxRects V2**, implementado de nuevo con rectángulos libres maximales, subdivisión completa, eliminación de áreas contenidas y selección global opcional de piezas pendientes. Prioriza menor superficie comercial, número de láminas y compactación del bloque. Es una heurística: **no garantiza el óptimo global**.
- MaxRects reserva la caja envolvente completa. Funciona especialmente bien con chapas de contorno rectangular, incluso con barrenos, pero **no es un algoritmo NFP** y no coloca piezas dentro de recortes. Para formas irregulares se compara con el motor poligonal anterior.
- Las rotaciones permitidas siguen siendo las establecidas por el usuario; para piezas iguales, MaxRects V2 evalúa cuánto cabría en filas/columnas antes de elegir su orientación inicial.
- La separación (gap) se reserva entre cajas, sin exigir una separación adicional contra el borde de la lámina aparte del margen definido.
- El módulo Perfiles y su motor 1D permanecen independientes.
- Antes de mostrar el resultado, el motor comprueba cantidad de piezas, límites de lámina y distancia entre contornos. Si una verificación falla, no se habilita la exportación de ese cálculo.

## Privacidad

- Los DXF se leen en tu navegador y no se suben a ningún servidor.
- No se usa `localStorage` ni `IndexedDB`. Los datos permanecen en memoria mientras la app está abierta; al cerrar la app o elegir **Crear nuevo cálculo**, se eliminan.
- El service worker solo guarda en caché los archivos de la app, nunca tus piezas ni tus cálculos.
- El PDF se descarga a la carpeta de descargas de tu equipo; esa copia la administras tú.

## Uso local

Los módulos de JavaScript requieren un servidor local (abrir `index.html` directamente puede bloquearlos):

```bash
python3 -m http.server 8000
```

Luego visita `http://localhost:8000`.

## Publicar en GitHub Pages

1. El repositorio debe ser público.
2. Sube los archivos a la raíz del repositorio `Robok25/Nesting`.
3. En GitHub, entra a **Settings → Pages**.
4. En *Source* elige **Deploy from a branch**, rama `main`, carpeta `/ (root)`, y guarda.
5. Espera un par de minutos. La URL será `https://robok25.github.io/Nesting/`.
6. En el celular ábrela en el navegador y elige **Agregar a pantalla de inicio**.

## Estructura

```
index.html            interfaz por etapas
manifest.webmanifest  configuración PWA
sw.js                 caché offline de la app
js/dxf.js             lectura de DXF y contornos
js/nester.js          colocación con colisiones y gap, por grupo material+calibre
js/app.js             interfaz, resumen, dibujo SVG, PDF y DXF
icons/icon.svg        ícono
```

## Licencia

MIT. Ver `LICENSE`.

## Seguridad de los resultados y pruebas

- Si modificas piezas o tipos de lámina después de calcular, se deshabilita la exportación del resultado anterior hasta recalcular.
- La exportación PDF confirma el resultado al completar la generación y muestra un error si el generador no está disponible.
- Ejecuta `npm test` (Node.js 22 o posterior) para probar geometrías DXF y casos del optimizador 2D.
- GitHub Actions ejecuta estas pruebas en cada propuesta de cambios.
- El cálculo de capacidad evalúa una sola hoja; el cálculo principal puede comparar varias estrategias de consumo.

### Límite de uso

Comprueba el DXF exportado y las separaciones de corte antes de enviar un trabajo a producción. Los resultados son aproximaciones de acomodo y no incluyen trayectorias de máquina, entradas de corte ni condiciones específicas de manufactura.

### Referencias del diseño del motor rectangular

- Jukka Jylänki, *A Thousand Ways to Pack the Bin* (2010), estructuras Maximal Rectangles y heurísticas BSSF/BAF/BL: https://github.com/juj/RectangleBinPack
- SVGnest (referencia **diferente** para geometría irregular NFP y optimización global): https://github.com/Jack000/SVGnest

La implementación MaxRects V2 del repositorio es propia; no se copia código de las bibliotecas citadas. Las pruebas automatizadas cubren retículas exactas, márgenes, separación positiva/cero, barrenos, conservación de geometría y lotes mixtos reproducibles. Las pruebas en DXF industriales reales siguen siendo necesarias antes de afirmar resultados equivalentes a un software CAM.

## Evaluación de calidad y regresión (rama de desarrollo)

Para evaluar el nesting más allá de la mera ausencia de colisiones se incluye
`js/nest-quality.js`: mide superficie comercial utilizada, láminas necesarias,
fragmentación aproximada y **mayor rectángulo libre conservador**. La métrica
de retazo NO representa la geometría exacta del retazo irregular y no debe
interpretarse como un plano de corte.

El optimizador prueba reordenamientos deterministas para lotes pequeños y
compara contra el algoritmo anterior. Mantiene verificaciones de cantidades,
límites y separación, sin modificar el módulo de perfiles.

### Validación industrial pendiente antes de publicar

Se necesitan DXF reales, las dimensiones del material, margen, separación
y giros permitidos para construir pruebas de regresión que verifiquen
*material comprado, aprovechamiento, ubicación, calidad del retazo,
distancias mínimas y archivos exportados*. La geometría real de piezas
cóncavas requiere un NFP/IFP fiable; MaxRects con cajas envolventes,
aunque sea mejorado, **no es equivalente a un optimizador NFP**.

Referencias técnicas: SVGnest (https://github.com/Jack000/SVGnest),
libnest2d (https://github.com/tamasmeszaros/libnest2d).

## Nuevas funciones de proyectos y recuperación

- **Ambos módulos** permiten guardar/abrir proyectos editables en JSON mediante una descarga manual, sin subir archivos a servidores.
- **Láminas** guarda geometría, unidades, cantidad, material y tipos de hoja; al abrir se exige volver a calcular antes de exportar.
- **Láminas** exporta CSV con hoja, identificación, ángulo, posición y caja envolvente. El CSV no es una trayectoria de corte.
- **Láminas** informa la mayor región rectangular libre conservadora, que no equivale necesariamente a un retazo irregular aprovechable.
- **Perfiles** permite determinar a partir de qué longitud se considerará potencialmente recuperable un sobrante; el valor no cambia el patrón de corte.

## Límites industriales

MaxRects sigue trabajando por cajas envolventes. El motor poligonal complementa el acomodo real, pero no constituye una implementación NFP/IFP completa con booleanas robustas. Tampoco se incluyen trayectorias CAM, corte por línea común o fijación de piezas. Los informes deben verificarse en fabricación antes de ejecutar cortes.

## Funciones adicionales de la versión revisada

- En Perfiles puedes indicar otras longitudes comerciales de la misma sección, por ejemplo `6;12` metros. El motor 1D compara alternativas de compra sin mezclar materiales o secciones.
- Cada barra indica su longitud comercial y sobrante; se diferencia retazo corto de retazo potencialmente reutilizable.
- En Láminas, la compactación final desplaza cajas hacia una esquina sin cambiar el ángulo o cruzar otras piezas. Cada candidato se vuelve a verificar y se revierte si no supera las restricciones.
- Los proyectos guardados se mantienen localmente en JSON, y los contornos DXF no se transfieren automáticamente a GitHub ni a otros servicios.

**No está implementado:** optimización exacta NFP/IFP para contornos arbitrarios, inventario persistente multiusuario de retazos ni programación CNC. Esta versión es un planificador con validaciones geométricas; requiere revisión humana antes de fabricar.

## Preparación geométrica avanzada y retazos (diciembre de 2026)

### Láminas: NFP y contacto de contornos

La nueva búsqueda añade una **frontera No-Fit Polygon exacta para parejas de contornos convexos**, calculada por suma de Minkowski de vértices y casco convexo; después verifica la separación real. En formas cóncavas simples y pequeñas, genera candidatos desde una descomposición en triángulos y la unión implícita de sus sumas de Minkowski, además de contactos de segmentos y vértices; siempre valida el contorno. **No hay todavía una biblioteca de booleanas robusta para NFP cóncavo completo con muchos vértices y barrenos**. MaxRects compite como alternativa conservadora por cajas envolventes. La selección final se verifica antes de mostrar o exportar.

No se promete un óptimo global: comparar múltiples órdenes y técnicas sigue siendo heurístico y puede requerir validación comparativa con software industrial para trabajos difíciles.

### Inventario de retazos rectangulares

- Después de un nesting completo, descargar **Guardar inventario de retazos** crea un archivo `nesting_inventario_retazos.json`, sin enviar geometría a la nube.
- Cada lámina contribuye como máximo con **una** región rectangular libre. Rectángulos libres máximos pueden superponerse; registrar varios de la misma lámina como retazos independientes falsearía el inventario.
- El inventario descargado está **sin verificar**. Antes de volver a usar un retazo, el usuario debe comprobar físicamente que el rectángulo existe, medirlo y marcar la casilla de confirmación al importar.
- La importación añade hojas limitadas a la **cantidad disponible**, no permite utilizar infinitas copias de cada retazo.
- El valor de inventario es un archivo JSON exportable/importable, **no** sincroniza existencias entre usuarios, almacenes ni proyectos.

### Preparación de corte no ejecutable

- **Orden de corte CSV** recomienda terminar todos los recortes interiores de una pieza antes de liberar su exterior. El DXF también coloca entidades de barrenos antes de exteriores como recomendación, pero los programas CAM pueden reordenarlas.
- **No es código G/M ejecutable**. No se emiten G-code, M-code, comandos de antorcha, velocidades, alturas, compensaciones de herramienta, entradas/salidas, microjuntas ni secuencias de cabezal: todo ello depende de máquina, controlador, proceso y plan de seguridad.
- Verificar el DXF importado en CAM, compensación de kerf, altura de corte, origen, placas, soportes y sentido de las trayectorias antes de usar en una máquina real.

Referencias: SVGnest (NFP y búsqueda global) https://github.com/Jack000/SVGnest y LinuxCNC, programación de G-code y compensaciones https://linuxcnc.org/docs/stable/html/gcode/g-code.html.
