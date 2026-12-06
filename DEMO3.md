# MeseroPR local demo 3

La tercera grabación: **Carmen dirige la semana de La Placita desde Horario**. Parte de una semana vacía, copia la
anterior, la revisa por puesto, arregla un conflicto y un choque de disponibilidad, ajusta turnos en la "Vista por
horas", publica, ve el lado del personal, cubre una baja con un gig y termina en Horas y Pagos. La **Parte 2** (antes
`DEMO4.md`) muestra los perfiles nuevos: fotos, tipos de cocina y "Ver detalles". Setup, cuentas y Stripe en modo de
prueba son los de `DEMO.md` §1, §2 y §5; este archivo es solo el guion y su registro.

Status key: ✅ shown and working · ⚠️ works with a caveat · ⛔ blocked (reason given) · ⬜ not demoed yet

**Cuándo grabar.** La Parte 1 necesita T1501 para un paso (§2 H5); "Cómo llegar" (§2 H9) usa T1500. Los pasos marcados
"(requiere T1501/M16)" dicen qué hace la app hoy. "Sugerir semana" (§1 B4) necesita T1602. T1503 (máximo 3 meses) aparece solo como "si se fusionó". La
Parte 2 necesita M17 (T1700–T1702); su sección F necesita T1703.

---

## 1. Antes de grabar

En este orden, **el mismo día de la grabación** (las semanas se calculan en hora de Puerto Rico el día en que corre
`demo3.mjs`):

1. `node scripts/demo/setup.mjs --demo3 --dry-run` (no escribe nada): lista el personal, la disponibilidad, los 32
   turnos de la semana pasada y el gig de Héctor en El Fogón, con las fechas de hoy.
2. `node scripts/demo/setup.mjs --reset --demo3`: base limpia más el personal de DEMO3 en Core (6 usuarios con
   teléfonos de demo 555-013x, membresías activas en La Placita y sus permisos de contacto HIRE), antes del backfill de
   eventos. **No vuelvas a correr setup después de que Marisol cree Café Mallorca** (Parte 2): setup la sembraría.
3. `node scripts/demo/run.mjs` y `stripe listen` como en `DEMO.md` §5.
4. `node scripts/demo/workers.mjs` (apps arriba): perfiles de gig de Ana, José, María, Pedro, Diego (y Sofía si hizo el
   suyo), con sus tipos de cocina y fotos (la Parte 2 lo necesita).
5. `node scripts/demo/demo3.mjs` (apps arriba, **después** de workers.mjs, que sobrescribe la disponibilidad de Ana y
   José). Escribe por las APIs de los servicios lo que solo tiene sentido con las apps corriendo: los puestos de La
   Placita, la disponibilidad semanal de los 8 compartida con La Placita, el perfil de Héctor, el gig de Héctor en El
   Fogón este sábado y los 32 turnos de la semana pasada, publicados. `--dry-run` imprime el plan sin llamar nada.
   Es idempotente: si falla a mitad, se puede volver a correr.

- **Graba de lunes a jueves.** El gig del §2 H es el sábado de esta semana y tiene que estar en el futuro al
  publicarlo. Los días ya pasados de la semana también se copian (no molesta, pero se ven).
- **El gig de Héctor en El Fogón** es un turno GIG de Workforce reservado en su Calendario, creado con las mismas dos
  llamadas que hace Marketplace al confirmar un gig. No hay anuncio ni match en Marketplace (eso pide pagos de Stripe):
  existe solo para el choque. No lo marques como trabajado ni lo pagues.
- **Pagos para aplicar:** Diego y Héctor necesitan pagos configurados en modo de prueba antes del §2 H ("Antes de
  aplicar, configura tus pagos", `DEMO2.md` §2 B): `/me/payouts` con cada uno.
- Hora de Puerto Rico: `node -e "console.log(new Date().toLocaleTimeString('es-PR',{timeZone:'America/Puerto_Rico'}))"`.
- Los códigos de acceso salen en `.demo/logs/web.log` (`[dev-sms]`).
- Horario de La Placita: http://localhost:3000/schedule/00000000-0000-4000-8000-000000000100

### Cuentas (ficticias)

| Quién | Teléfono | Papel en DEMO3 |
|---|---|---|
| Carmen Ortiz | +1 787-555-0002 | dueña de La Placita: hace casi todo el guion |
| Ana Rodríguez | +1 787-555-0010 | Mesera y bartender (seed); el lado del personal (§2 G) |
| José Martínez | +1 787-555-0011 | Cocinero (seed) |
| Valeria Cruz | +1 787-555-0130 | Mesera; ya no trabaja los martes (el choque de disponibilidad) |
| Ramón Báez | +1 787-555-0131 | Mesero |
| Héctor Rosado | +1 787-555-0132 | Bartender; tiene un gig en El Fogón el sábado (el conflicto) |
| Yesenia Figueroa | +1 787-555-0133 | Cocinera (días) |
| Andrés Medina | +1 787-555-0134 | Ayudante de mesero; no puede ir el sábado (§2 H) |
| Camila Reyes | +1 787-555-0135 | Anfitriona (fines de semana) |
| Diego Vázquez | +1 787-555-0015 | trabajador de gigs (seed + workers.mjs); cubre el sábado |
| Luis Rivera | +1 787-555-0003 | dueño de El Fogón (opcional: ver a Héctor en su fila de Gigs) |

### Disponibilidad compartida con La Placita (la misma todas las semanas)

| Persona | Días y horas | Nota |
|---|---|---|
| Ana | mar–sáb 16:00–24:00 | parcial (noches) |
| José | mar–dom 10:00–24:00 | |
| Valeria | mié–dom 10:00–24:00 | **día libre: martes** |
| Ramón | mar–dom 10:00–24:00 | |
| Héctor | mar–dom 16:00–24:00 | parcial (noches) |
| Yesenia | mar–dom 09:00–17:00 | parcial (días) |
| Andrés | jue–dom 16:00–24:00 | parcial |
| Camila | vie–dom 10:00–24:00 | parcial (fines de semana) |

Los lunes La Placita cierra. La semana pasada tiene 32 turnos, todos con persona y publicados; el de Valeria el martes
17:00–23:00 cae fuera de su disponibilidad (ella la cambió esta semana).

## 2. Parte 1 — La semana en Horario (Carmen)

### A. La semana vacía
1. ⬜ Carmen entra (`/login`, +1 787-555-0002) → barra lateral "Mi restaurante: La Placita" → **Horario**. La semana
   actual está vacía: filas por persona, "Sin asignar" arriba, hoy en azul claro.
   *Qué mirar:* las 8 personas aparecen aunque no tengan turnos esta semana ("Sin puesto" hasta que tengan uno).
2. ⬜ **‹** (Semana anterior): 32 tarjetas "Confirmado", agrupadas por puesto (Anfitrión/a, Ayudante de mesero,
   Bartender, Cocinero/a, Mesero/a), totales por día y por persona. **Hoy** vuelve a la semana actual.

### B. Copiar semana anterior
1. ⬜ **Copiar semana anterior**. *Qué mirar:* "Copia lista. Los turnos copiados quedaron como borrador." y la lista
   **Creados: 31 · Abiertos por ocupación: 1 · No se pudieron copiar: 0**. Las tarjetas copiadas dicen "Pendiente".
2. ⬜ El sábado 17:00–23:00 de Bartender quedó en **Sin asignar**: Héctor está ocupado a esa hora (su gig en El Fogón).
   *Qué mirar:* la app no dice dónde está ocupado (privacidad: ni el nombre del otro restaurante ni la hora).
3. ⬜ La tabla muestra la disponibilidad que cada persona compartió con La Placita: los días disponibles salen
   sombreados y, al pasar el ratón o enfocar la celda con el teclado, dicen las horas ("Disponible 4:00 p. m.–12:00 a. m.");
   los días sin disponibilidad dicen "No disponible". La tarjeta del martes 17:00–23:00 de Valeria sale con
   **Conflicto** y el motivo **"Fuera de su disponibilidad"** (es el único conflicto de la copia).
   *Qué mirar:* la celda del sábado de Héctor dice "· ocupado", sin hora ni restaurante. El turno abierto del sábado
   no se marca: no tiene persona. Quien nunca compartió su disponibilidad diría "Sin disponibilidad compartida" bajo
   su nombre (aquí las 8 la compartieron).

4. ⬜ (requiere T1602) **Sugerir semana**, antes de arreglar a mano lo que quedó sin asignar. El botón está activo
   porque queda un turno abierto: el sábado de Bartender, 5:00–11:00 p. m., el que Héctor no puede cubrir (su gig en
   El Fogón). *Qué mirar:* la ventana **Sugerir semana** con una sola fila, **Bartender → Ana Rodríguez**, con los
   motivos **Disponible · 18 h esta semana · En su horario preferido**. Ana trabaja martes, miércoles y jueves de
   5:00 a 11:00 p. m. (18 h), su disponibilidad cubre el sábado y su perfil prefiere sábados. Nadie más sale: José
   tiene cocina el sábado de 4:00 a 11:00 p. m., Héctor está en el gig, y el resto no tiene bartender en su perfil.
   Sin "Nadie disponible". La casilla de Ana sale marcada: **Aplicar 1 turno** → "Turno asignado. Sigue como borrador
   hasta que publiques la semana." La tarjeta del sábado pasa a Ana y sigue **Pendiente**. Con este paso, D1 y E4
   (el turno abierto del sábado) ya no tienen nada que arreglar: sáltalos.
   *Opcional, para ver el aviso de gigs:* antes de Sugerir, crea un turno abierto de **Ayudante de mesero** el jueves
   6:00–10:00 p. m. (**Nuevo turno**, sin persona). Andrés y Héctor trabajan a esa hora (la copia del jueves) y nadie
   más tiene ese puesto: la ventana lo lista en **Nadie disponible: publícalo como gig**, con **Cubrir turnos**, que
   lleva a `/fill-gaps/<id>`. Esa tarjeta queda en "Sin asignar" para Cubrir turnos (§2 H); E4 no la usa.
   Las cifras se calcularon a mano desde `scripts/demo/demo3.mjs` y `scripts/demo/workers.mjs` (el perfil de Ana
   tiene Bartender y prefiere sábado y domingo): comprobarlas el día de la grabación.

### C. Revisar por puesto
1. ⬜ Filtro de puesto → **Bartender**: Héctor (jueves y viernes) y el sábado abierto. **Cocinero/a**: José y
   Yesenia, sin huecos. **Todos los roles** para volver.
   *Qué mirar:* quien no tiene turnos esta semana sigue visible bajo cualquier puesto, para poder programarlo.
2. ⬜ Los totales por persona: Yesenia 36 h, José 35 h; Ana 18 h por ahora.

### D. Arreglar el conflicto y el choque de disponibilidad
1. ⬜ **Conflicto:** abre la tarjeta abierta del sábado 17:00–23:00 → **Empleado: Héctor Rosado** → Guardar cambios.
   *Qué mirar:* "Esa persona ya tiene un turno a esa hora." (el Calendario de Héctor lo protege). Cierra sin guardar;
   este turno se arregla arrastrando en el §2 E4.
2. ⬜ **Choque de disponibilidad:** el martes 17:00–23:00 de Valeria, marcado "Fuera de su disponibilidad" (§2 B3);
   su martes no está sombreado ("No disponible"). Abre la tarjeta → **Empleado: Ana Rodríguez** → Guardar cambios.
   *Qué mirar:* "Turno actualizado."; la tarjeta pasa a la fila de Ana (su martes está sombreado, 4:00 p. m.–12:00 a. m.),
   sigue "Pendiente" y ya no dice Conflicto. Si Carmen pulsa **Publicar semana** antes de arreglarlo, la app primero
   lista el conflicto ("Conflictos antes de publicar": Valeria, martes, la hora y el motivo) con "Publicar de todos
   modos" y "Volver al horario": avisa, no bloquea.
3. ⬜ **Sugeridos** (T1601), el mismo arreglo con un clic: abre la tarjeta del martes 17:00–23:00 de Valeria (antes
   de D2, o deshaz D2 primero). Bajo "Empleado", **Sugeridos** ordena al personal de Mesero/a libre a esa hora:
   1. **Ana Rodríguez**: "Disponible · 18 h esta semana · Fuera de su horario preferido" (su perfil de gigs prefiere
      sábado y domingo; si su perfil no existe, esa última parte no sale).
   2. **Ramón Báez**: "Disponible · 26 h esta semana · Solo 1 h de descanso" (sale a las 4:00 p. m. del turno de la
      mañana).
   3. **Valeria Cruz**: "Fuera de su disponibilidad · 16 h esta semana", con **Asignado** en vez del botón.

   **Asignar** junto a Ana → "Turno actualizado.", como en D2. *Qué mirar:* José, Héctor, Yesenia, Andrés y Camila no
   salen (otro puesto); nadie con el día libre o con un turno a esa hora aparece; los motivos nunca dicen dónde más
   trabaja alguien. Cada botón se lee "Asignar a Ana Rodríguez" con sus motivos (lector de pantalla) y funciona con
   Tab y Enter. Al final, "¿Nadie del equipo puede? Buscar personal de gigs en Cubrir turnos" lleva a Cubrir turnos;
   anunciar el turno abierto como gig desde aquí sigue pendiente (T1505, §4).

### E. Vista por horas
1. ⬜ **Vista por horas** (la elección se recuerda en este navegador). Línea de 24 horas por persona, de 6:00 a 2:00.
2. ⬜ **Arrastrar para crear:** en la fila "Sin asignar", el viernes de 18:00 a 22:00 → el editor se abre con esas
   horas → puesto **Mesero/a** → Crear turno. *Qué mirar:* "Turno creado.", tarjeta "Pendiente" sin persona.
3. ⬜ **Mover y estirar:** arrastra el miércoles de Yesenia una hora más tarde (11:00–17:00, dentro de su
   disponibilidad); estira el viernes de José de 23:00 a 23:30. *Qué mirar:* "Turno actualizado." en cada cambio; si
   algo falla, la tarjeta vuelve a su sitio y sale el mensaje.
4. ⬜ **Arrastrar un turno abierto a una persona:** el Bartender abierto del sábado → a la fila de **Ana** (libre esa
   noche). El Mesero/a abierto del viernes 18:00–22:00 → a **Ramón** (almuerza ese día hasta las 16:00).
   *Qué mirar:* ya no queda nada en "Sin asignar"; arrastrarlo a Héctor da "Esa persona ya tiene un turno a esa hora."
   y la tarjeta vuelve.

### F. Publicar semana
1. ⬜ **Publicar semana**. *Qué mirar:* "Semana publicada."; "Pendiente" pasa a "Confirmado" (con persona) o "Abierto"
   (sin persona).
2. ⬜ Personal avisado: `.demo/logs/notifications.log` muestra "Tienes un turno nuevo" por turno (SMS de consola y
   push); `relay.log` muestra `workforce.shift.published`.
3. ⬜ **Horas** (`/schedule/<id>/hours`): horas programadas por persona esta semana (cuenta solo turnos publicados).
4. ⬜ (si T1503 se fusionó) **›** se detiene en la última semana dentro de 3 meses y el editor no deja una fecha
   posterior: "Solo puedes programar hasta 3 meses por adelantado."

### G. El lado del personal
1. ⬜ Cerrar sesión → **Ana** (+1 787-555-0010) → **Mis turnos**: bajo La Placita, sus turnos de los próximos 14 días,
   con el martes y el sábado que Carmen le pasó. *Qué mirar:* solo ve sus turnos; la barra lateral solo tiene enlaces
   de empleado (sin grupo de restaurante).
2. ⬜ **Disponibilidad** (`/me/availability`): mar–sáb 16:00–24:00, compartida con La Placita. Es semanal: vale para
   esta semana y la próxima.
3. ⬜ **Calendario** (`/me/calendar`): copiar el enlace de suscripción (ICS) y añadirlo a un calendario (Google,
   Apple); el feed trae los turnos con el nombre del restaurante. **Revocar enlace** (rojo claro) lo invalida.
4. ⬜ **Héctor** (+1 787-555-0132) → **Calendario**: su feed trae el gig del sábado en El Fogón y sus turnos de La
   Placita. *Qué mirar:* **Mis turnos** solo lista La Placita (el gig no es un turno de membresía; ver §4).

### H. Alguien no puede ir → Cubrir turnos → gig
1. ⬜ Andrés no puede el sábado. **Hoy** no hay pantalla para pedir el día libre ni cambiar turnos: se lo dice a Carmen
   por fuera de la app. Carmen, en Horario: tarjeta del sábado 17:00–23:00 de Andrés → **Empleado: Sin asignar** →
   Guardar cambios. *Qué mirar:* la tarjeta sube a "Sin asignar", estado "Abierto".
2. ⬜ **Turnos abiertos** (`/schedule/<id>/gaps`): el sábado lista 17:00–23:00 Ayudante de mesero.
3. ⬜ **Publicarlo como gig.** **Hoy** no hay botón desde el turno abierto: `/offers/<id>` → Publicar turno →
   Ayudante de mesero, sábado 17:00–23:00, $15/h, nota "Cubre una baja". *Qué mirar:* aparece en `/gigs` con la paga
   estimada. Es un turno nuevo; el abierto del horario se cancela en el paso 8.
4. ⬜ **Cubrir turnos** (`/fill-gaps/<id>`): el anuncio del sábado y la lista ordenada con motivos. *Qué mirar:* Diego
   (Ayudante de mesero, disponible el sábado por la noche). Pedro también es ayudante, pero su mínimo es $18/h: no
   debería salir para un gig de $15/h (`DEMO.md` §2). **Ver detalles** abre el perfil de Diego.
5. ⬜ (requiere T1501) **Héctor**, ocupado en El Fogón, abre el gig en `/gigs`: "Ya tienes un turno a esa hora." bajo
   el botón y **Aplicar** desactivado. **Hoy** puede aplicar; si Carmen lo aceptara, la reserva falla con "No se pudo
   asignar: la persona ya tiene un turno a esa hora" y el anuncio se reabre (T1301). Sin T1501, salta este paso o
   enseña ese camino.
6. ⬜ **Diego** (+1 787-555-0015) aplica: "Solicitud enviada."
7. ⬜ Carmen en `/offers/<id>`: tarjeta "Diego V." (foto, ★ o "Nuevo", puestos) → **Aceptar**. *Qué mirar:*
   `relay.log` con `marketplace.match.confirmed`; "Ver teléfono" en la reserva (permiso BOOKING, queda en
   `ContactAccessLog`).
8. ⬜ Horario, semana actual: fila **Gigs** con Diego el sábado. Arrastrarle otro turno da "Las personas de gigs solo
   trabajan el turno que aceptaron…". Cancela el Ayudante de mesero abierto del sábado (editor → **Cancelar turno** →
   "Turno cancelado.").
9. ⬜ **Diego** → `/applications` (Mis solicitudes) → **Turnos confirmados**: el gig del sábado trae **Cómo llegar**
   con "Calle Falsa 123, Local 2, San Juan, PR 00901" y **Abrir en mapas** (Google Maps en otra pestaña, con el pin
   de La Placita). *Qué mirar:* antes de que Carmen lo aceptara, en `/gigs` y en "Ver detalles", solo salía el
   municipio (San Juan); lo ve desde la reserva hasta 24 h después del turno. El personal de La Placita lo ve en
   **Mis turnos**, encima de sus turnos. Carmen lo cambia en **Configuración** → "Ubicación (privada)": dirección
   completa o pin ("Usar mi ubicación actual" o pegar las coordenadas de Google Maps), al menos uno de los dos.
   Si la reserva se acaba de confirmar y aún no sale, recarga: llega con el evento `marketplace.match.confirmed`.

### I. Horas y Pagos
1. ⬜ **Horas**: Ana sube a 30 h (martes y sábado añadidos); Diego aparece con sus 6 h del gig.
2. ⬜ **Pagos del gig.** Mueve el gig de Diego al pasado en vez de esperar: es el gig más próximo (el de Héctor empieza
   una hora después), así que `node scripts/demo/shift-gig.mjs --minutes -<n> --dry-run` y luego sin `--dry-run`, con
   `<n>` = minutos hasta el sábado 17:00 más 60 (`DEMO.md` §1). Luego `/ratings/<id>` → **Marcar como trabajado** →
   Pagos → "Horas por confirmar" → **Confirmar horas** → cargo a la tarjeta de prueba 4242 → "Pagado".

### J. Detrás de cámaras (terminal)
- `node scripts/demo/setup.mjs --demo3 --dry-run` antes de la toma: el plan con las fechas del día.
- `relay.log`: `core.membership.activated` (las 6 personas nuevas), `calendar.availability.updated`,
  `workforce.shift.assigned` / `.published`, `marketplace.match.confirmed`.
- `notifications.log`: "Tienes un turno nuevo", "Tu turno cambió".

## 3. Parte 2 — Perfiles: fotos, tipos de cocina y Ver detalles

Antes `DEMO4.md`. Los perfiles nuevos (M17): tipos de cocina, más fotos, el menú y la hoja "Ver detalles" para dueños y
trabajadores. Las imágenes son placeholders dibujados en local (sin descargas ni token de Blob): la demo las guarda, y
las fotos que se suban durante la demo, en `.demo/blobs/`.

**Grabar después de M17 (T1700–T1702).** La sección F ("si se fusionó") necesita T1703.

### Antes de grabar (Parte 2)
- Setup como en §1 (`--reset` para una base limpia; `--dry-run` muestra las imágenes y filas sin escribir). Café
  Mallorca se crea durante la demo (la sección A llena su perfil), así que no debe existir cuando corre setup; **no
  vuelvas a correr setup después de que Marisol la cree**: la sembraría.
- `node scripts/demo/workers.mjs` (apps arriba) es obligatorio aquí: guarda los tipos de cocina y las fotos de galería
  de los trabajadores.
- Cuentas (`DEMO.md` §2): Carmen (La Placita, +1 787-555-0002), Ana (+1 787-555-0010), José (+1 787-555-0011), Sofía
  (+1 787-555-0014). Marisol crea Café Mallorca en `DEMO2.md` §2 D (+1 787-555-0121); usa su cuenta aquí.
- Los que aplican pueden necesitar pagos antes ("Antes de aplicar, configura tus pagos", `DEMO2.md` §2 B): configúralos
  en modo de prueba antes de la sección C.

### A. Marisol llena el perfil de su restaurante (Configuración)
Café Mallorca existe, sin tipos de cocina ni fotos todavía.
1. ⬜ Configuración → **Tipos de cocina**: elige **Desayunos / café** y **Panadería y repostería** (hasta 5) → Guardar.
2. ⬜ **Fotos y menú** → **Añadir foto del lugar**, dos veces (JPG, PNG, WebP o AVIF, hasta 2 MB). Una tercera se
   rechaza: "Ya tienes 2 fotos del lugar…".
3. ⬜ **Subir menú** con una foto del menú. El formulario dice que no incluya teléfonos personales; enséñalo.

### B. Sofía añade cocinas y fotos (Mi perfil)
Sofía empieza con dos tipos de cocina y su foto principal, sin fotos adicionales.
1. ⬜ `/me/profile` → **Tipos de cocina que conoces**: añade **Mexicana** (hasta 5) → guardar. Su tarjeta muestra como
   mucho dos etiquetas y "+N" para el resto.
2. ⬜ **Más fotos** → **Añadir foto** dos veces. Una tercera se rechaza: "Ya tienes 2 fotos adicionales…". **Mover
   antes / Mover después** las reordena.

### C. Dueña: solicitudes, "Ver detalles" y los botones de decisión
1. ⬜ Carmen publica un gig en `/offers` como en `DEMO2.md` §2 A (Cocinero/a, mañana 6–10 PM, $18/h).
2. ⬜ Ana y Sofía aplican con **Aplicar** (en el tablero de gigs o en la hoja del gig).
3. ⬜ Carmen abre las solicitudes del anuncio y toca **Ver detalles** en la primera: el carrusel de fotos (deslizar,
   flechas, puntos; "Foto 2 de 3"), las etiquetas de cocina, "Sobre mí".
4. ⬜ **Siguiente** y **Anterior** recorren las solicitudes, y la URL guarda la abierta (`?detalle=<id>`). Deslizar
   solo navega; nada se decide deslizando.
5. ⬜ Decide con los botones: **Aceptar** en una solicitud. Esc cierra la hoja y vuelve a la misma posición.

### D. Trabajador: "Ver detalles" de un gig, las fotos y el menú
1. ⬜ Ana, con sesión, en `/gigs`: el gig de La Placita de Carmen → **Ver detalles**. Desliza el carrusel "Fotos del
   lugar" (dos fotos), o usa las flechas y los puntos.
2. ⬜ **Ver menú** abre la foto del menú a tamaño completo. **Acercar** / **Alejar** (dos dedos en el teléfono).
3. ⬜ De vuelta en la hoja: la política de propinas y la descripción del restaurante.

### E. La página pública `/r/la-placita-sj01`
1. ⬜ **Sin sesión**: se ven los tipos de cocina (Comida criolla, Comida típica); las fotos del lugar y el menú no (no
   se sirven subidas a visitantes sin sesión), y el logo muestra iniciales, como en `DEMO.md` §3 A.
2. ⬜ **Con sesión** como Ana: las dos fotos del lugar y el menú, y también los tipos de cocina.

### F. Si se fusionó: motivos de cocina y filtros (T1703)
1. ⬜ `/for-you` como Ana: el gig de Carmen muestra el motivo "Cocina criolla, como tu experiencia" (Ana conoce Comida
   criolla).
2. ⬜ Tablero `/gigs`: el filtro **Tipo de cocina** en Comida criolla deja los gigs de La Placita.
3. ⬜ **Buscar personal** como Carmen: el mismo filtro, y la tarjeta de Ana dice "Conoce comida criolla".

### G. Detrás de cámaras (terminal)
- `node scripts/demo/setup.mjs --dry-run` lista los placeholders y las filas (antes de la toma).
- `.demo/logs/relay.log`: `core.restaurant.updated` de La Placita lleva sus tipos de cocina y las URL de las fotos a
  marketplace.
- `.demo/blobs/`: los placeholders, y las fotos subidas en las secciones A y B (carpeta de la demo, no el Blob store).

## 4. Candidatos encontrados al escribir el guion (M16 o tarjetas nuevas)

Sin arreglar aquí; para revisar en la lectura contra la app y decidir.
- **Publicar como gig desde un turno abierto.** "Turnos abiertos" y el horario no tienen botón para anunciar un hueco
  como gig: el anuncio de `/offers` crea un turno GIG aparte y el abierto hay que cancelarlo a mano (§2 H3, H8). Y
  "Cubrir turnos" solo ordena gente para *anuncios*, no para los turnos abiertos del horario.
- **Días libres y cambios de turno sin pantalla.** Workforce tiene las API de tiempo libre y de cambios (T304), pero
  la web no tiene pantallas: el personal no puede avisar que no puede ir (§2 H1; `DEMO.md` §3 D2 tampoco se puede
  grabar).
- **El dueño no ve la disponibilidad del personal** fuera de la tabla (§2 D2). T1600 la muestra en la vista "Semana"
  (sombreado y conflictos); la "Vista por horas" marca los conflictos pero no sombrea horas.
- **A quien se le quita un turno no se le avisa.** Quitar a la persona emite `workforce.shift.changed` con la persona
  ya vacía, así que Notificaciones no avisa a Andrés (§2 H1). Verificar.
- **Los borradores llegan al personal antes de publicar.** Crear o copiar un turno con persona emite
  `workforce.shift.assigned` aunque sea borrador ("Tienes un turno nuevo" antes de "Publicar semana", y otro aviso al
  publicar); Mis turnos lista los turnos sin filtrar el borrador, y el Calendario (y el feed) los reserva desde el
  borrador. Verificar en la lectura (§2 B1, F2).
- **Los gigs no salen en Mis turnos.** Mis turnos lee solo los turnos de las membresías; un gig reservado sale en el
  Calendario y en Mis solicitudes, no en Mis turnos (§2 G4).
- **Copia y días pasados.** "Copiar semana anterior" también copia los días de la semana que ya pasaron (§1). Quizá
  saltarlos o preguntarlo.
- **Nombres de puesto distintos.** `POSITION_LABELS` dice "Ayudante de mesero" y "Anfitrión/a"; el diccionario del
  horario (`positionCodes`) dice "Ayudante de mesa", "Anfitrión" y "Mesero". Unificar.
- **workers.mjs y los días.** Su comentario y `DEMO.md` §2 dicen "viernes y sábado", pero las reglas usan
  `weekday` 5 y 6, que en Calendar (0 = lunes) son **sábado y domingo**. DEMO3 cuenta con eso (Diego disponible el
  sábado); corregir el comentario o los días.

## 5. Run log
_(vacío: añade una fila por corrida, como en `DEMO.md` §6)_
