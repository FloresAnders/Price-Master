TIMEMASTER HERRAMIENTAS 1.2.17
================================

Esta extensión reúne CambioTab, vinculación de TABs entre cuentas, división de efectivo, movimiento entre medios
de pago, cierre automático del modal de impresión de Contica, SumaTiempos,
ingreso de venta con Ctrl+Enter y MoverEnter en una sola instalación. Las tres extensiones originales permanecen
como respaldo, pero deben estar desactivadas mientras se usa esta versión para
evitar acciones duplicadas.

INSTALACIÓN EN EDGE O CHROME
----------------------------
1. Extraiga TimeMasterHerramientas.zip, si va a instalar desde el ZIP.
2. Abra edge://extensions o chrome://extensions.
3. Active el modo de desarrollador.
4. Pulse "Cargar descomprimida" y seleccione la carpeta TimeMasterHerramientas.
5. Desactive CambioTab, SumaTiempos y moverenter antiguas.
6. Recargue las pestañas abiertas de Contica y Gente Crystal.

CONTROLES Y VALORES INICIALES
-----------------------------
- CambioTab en Contica: activado.
- Vincular TABs entre cuentas: desactivado; rango inicial de 1 a 20.
- Facturas visibles en Contica: desactivado; 3 pestañas adicionales.
- Cierre del modal de impresión en Contica: desactivado.
- Omitir impresión en Contica: desactivado; botón horario desde las 05:00 PM.
- División de efectivo en Contica: desactivada.
- Movimiento entre medios de pago en Contica: desactivado.
- Modal de monto de pago en Contica: desactivado; sus cinco opciones también.
- SumaTiempos en Gente Crystal: activado.
- Ingresar venta con Ctrl+Enter en Gente Crystal: desactivado.
- Impresión automática en Gente Crystal: desactivada.
- Imprimir Automatico en: desactivado; nombre inicial de impresora TIEMPOS.
- Resaltado de líneas del tiquete en Gente Crystal: desactivado.
- Formato completo de impresión BCR en about:blank: desactivado.

Pulse el icono de la extensión para cambiar cada función por separado. Los
cambios se aplican inmediatamente a las páginas compatibles ya abiertas.

CAMBIOTAB EN CONTICA
--------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

- Ctrl+Alt+Flecha derecha: pestaña disponible siguiente entre 1 y 7; de 7 vuelve a 1.
- Ctrl+Alt+Flecha izquierda: pestaña disponible anterior entre 1 y 7; de 1 vuelve a 7.
- Ctrl+Alt+1 a Ctrl+Alt+9: abrir directamente esa pestaña.
- También acepta los números del teclado numérico.

VINCULAR TABS ENTRE CUENTAS EN CONTICA
--------------------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Desactivada por defecto. En el popup, active la herramienta, escriba TAB inicial
y TAB final, y pulse Guardar. El rango se comparte entre los usuarios de Contica
que usan esta misma computadora y el mismo perfil del navegador.

La primera cuenta establece los datos compartidos. Cuando otra cuenta entra por
primera vez, sus productos preexistentes se fusionan una sola vez: productos
iguales suman cantidad y productos distintos se agregan. Desde ese momento,
productos, cantidades y eliminaciones del rango se replican a las cuentas ya
vinculadas. Si la TAB modificada está abierta, Contica recarga sus datos.

FACTURAS VISIBLES EN CONTICA
----------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Desactivada por defecto. Puede mostrar de 0 a 12 pestañas adicionales después
de las 7 originales. La cantidad real se limita automáticamente al espacio
disponible. Las facturas restantes continúan accesibles desde el menú original.

CIERRE DEL MODAL DE IMPRESIÓN EN CONTICA
----------------------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Al activarlo, puede definir desde el popup un tiempo entero de 1 segundo en
adelante; el valor inicial es 5 segundos. La extensión detecta cada apertura de
#printInvoice, espera el tiempo configurado y pulsa una sola vez el botón X / ESC
del mismo modal. La espera se cancela si el modal se cierra antes o si la
herramienta se desactiva.

Mientras transcurre la espera, muestra un recordatorio lateral con el mensaje
inicial "Recuerde consultar si desea la factura impresa". El texto puede
cambiarse desde el popup de la extensión y se guarda para las siguientes ventas.

OMITIR IMPRESIÓN CON CTRL/SHIFT+ENTER EN CONTICA
------------------------------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Desactivada por defecto. Enter funciona normalmente. Ctrl+Enter o Shift+Enter
arma la omisión de los documentos físicos de la próxima venta enviados a Navedi.
La ventana vence después de 15 segundos y Escape la cancela.

La hora inicial es 05:00 PM y puede cambiarse desde el popup. Desde esa hora
hasta las 11:59 PM aparece un botón inmediatamente antes de Ventas. Al activarlo,
omite todos los documentos de venta elegibles. El botón vuelve a inactivo al
recargar, salir del punto de venta, desactivar la herramienta o llegar a
medianoche; la hora configurada sí permanece guardada.

Solo actúa en el punto de venta y sobre solicitudes print enviadas a
wss://localhost:8181/ que contienen TIQUETE ELECTRÓNICO, FACTURA ELECTRÓNICA o
una COMANDA con los códigos exactos R08, T11, K00, L00 y C00. No cambia el
pago, el documento fiscal, la impresora configurada ni otros mensajes de Navedi.

DIVISIÓN DE EFECTIVO EN CONTICA
-------------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Al activarla, permite escribir una división directamente en los campos de
efectivo en dólares o colones. Acepta divisores del 2 al 5; por ejemplo,
7500/2 se reemplaza por 3750 en el mismo campo. Los resultados no exactos se
redondean a dos decimales. Los demás campos de pago no se modifican.

MOVER MONTO ENTRE MEDIOS DE PAGO EN CONTICA
--------------------------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Al activarlo, pulse E, T o S dentro de un campo de pago para mover su monto a
efectivo, tarjeta o SINPE, respectivamente, conservando la moneda. El destino
reemplaza cualquier monto anterior. Si el origen está vacío, solamente mueve
el cursor al campo de destino.

MODAL DE MONTO DE PAGO EN CONTICA
---------------------------------
Sitio: https://contica.app/app/modules/punto_de_venta/*

Desactivado por defecto. Al activar la opción principal, el popup muestra una
lista con cinco características independientes: texto más grande, inputs más
altos, monto de vuelto anterior más grande, redimensionar el modal desde sus
esquinas y formato de montos en colones.
El tamaño del texto puede ajustarse entre 12 y 36 px. Los inputs permiten elegir
la altura Actual, Alto (52 px) o Muy alto (64 px).

El tamaño del monto “Vuelto de la factura anterior” puede ajustarse entre 12 y
72 px; el valor inicial es 32 px. Solo cambia
`.pv-sale-summary__carryover-value`, no su título ni otros totales.

El redimensionado guarda el último ancho y alto usados para las siguientes
aperturas y aumenta proporcionalmente el texto y los campos al agrandar el
modal. Al aumentar la altura, distribuye las filas por todo el espacio
disponible y también escala el texto y los inputs. El formato CRC inserta
espacios entre miles mientras se escribe, pero
entrega a Contica el valor numérico sin espacios, y no permite superar
₡1 000 000. No modifica dólares, números de comprobante ni referencias. Las
expresiones de Dividir efectivo, como 7500/2, se conservan para que esa
herramienta pueda resolverlas.
Cuando el resultado es negativo, Faltante, el simbolo y el monto se muestran
en rojo intenso; Vuelto conserva su color normal.

SUMATIEMPOS EN GENTE CRYSTAL
----------------------------
Sitio: https://gentecrystal.net/controllers/sales/SalesController.php*

El panel muestra:

  total general = total del tiquete
                + cantidad de números × (monto principal + monto compañero)

El monto compañero solo se suma cuando su control está visible y habilitado.

INGRESAR VENTA CON CTRL+ENTER EN GENTE CRYSTAL
----------------------------------------------
Sitio: https://gentecrystal.net/controllers/sales/SalesController.php*

Al activarlo, Ctrl+Enter o Ctrl+Enter del teclado numérico pulsa una sola vez
el botón #btn-submit-sale. El atajo no actúa cuando el botón no existe, está
oculto o deshabilitado.

IMPRESIÓN AUTOMÁTICA EN GENTE CRYSTAL
-------------------------------------
Al activarla, la extensión pulsa una sola vez el botón de impresión web por
cada apertura del diálogo de venta completada. Esto abre o envía la impresión
según la configuración del navegador; no equivale por sí solo a aceptar el
diálogo nativo de impresión.

Para impresión totalmente desatendida, Edge o Chrome debe iniciarse con la
opción --kiosk-printing y la impresora correcta debe estar configurada. Use esa
opción únicamente en un equipo controlado destinado a caja.

IMPRESIÓN DIRECTA EN TIEMPOS MEDIANTE QZ TRAY
---------------------------------------------
Sitio: https://gentecrystal.net/print_pagos.php*

Al activarla, aparece un campo para guardar el nombre de la impresora.
window.print() y Ctrl+P envían el HTML del comprobante a esa impresora mediante
QZ Tray. El nombre inicial es TIEMPOS. Requiere QZ Tray abierto y conexión a
Internet para cargar qz-tray.js desde jsDelivr. Si QZ
Tray falla o no encuentra la impresora, abre la impresión normal como respaldo.

RESALTAR LÍNEAS DEL TIQUETE EN GENTE CRYSTAL
--------------------------------------------
Sitio: https://gentecrystal.net/print_pagos.php*

Al pulsar el interruptor del popup principal se abre un configurador separado.
Este muestra las últimas líneas detectadas en el tiquete y permite elegirlas
individualmente, seleccionar todas o no seleccionar ninguna. El formato común
de tamaño (10 a 72 px), grosor (600 a 900) y tipo de letra se aplica solamente
a las líneas marcadas. Los valores iniciales son 22 px, grosor 700 y el tipo de
letra original.

La activación, la selección lógica de líneas y la fuente cambian únicamente al
pulsar Guardar configuración. Restablecer valores modifica el borrador, pero no
escribe en storage hasta guardar. La identidad lógica se conserva cuando cambia
el código, la fecha u otro valor del tiquete. Las líneas nuevas aparecen sin
marcar una vez inicializada la selección.

FORMATO COMPLETO DE IMPRESIÓN BCR
---------------------------------
Sitio iniciador: https://www.bcrcorresponsal.bancobcr.com/*

Al pulsar el interruptor se abre el mismo tipo de configurador para el
comprobante generado dentro de about:blank. Muestra sus últimas líneas
detectadas y permite aplicar una fuente común solo a las líneas marcadas. Los
valores iniciales son 21 px, grosor 900 y Verdana. Tamaño permitido: 10 a 72 px.
La activación, selección y fuente se persisten juntas al pulsar Guardar
configuración. Restablecer valores cambia únicamente el borrador hasta guardar.

El catálogo lógico de líneas se conserva permanentemente y acumula campos de
los distintos tipos de comprobante. Los valores variables no crean duplicados:
por ejemplo, CONVENIO: LIBERTY MOVIL y CONVENIO: RECARGA LIBERTY usan la misma
identidad CONVENIO. Solo se guardan permanentemente el identificador y la
etiqueta lógica; nombres, teléfonos, referencias, montos y el texto actual se
mantienen únicamente durante la sesión del navegador. La impresión espera a que
storage cargue y el formato quede aplicado antes de abrir el diálogo nativo; si
la página reemplaza su DOM, las líneas se detectan y formatean de nuevo. También
reconoce las variantes de reimpresión BCR tablaConcentrador y reciboImpresion.

ACTUALIZACIONES
---------------
Después de reemplazar archivos o recargar la extensión desde la página de
extensiones, recargue también las pestañas de Contica, Gente Crystal y BCR.
