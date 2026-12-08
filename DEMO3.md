# MeseroPR local demo 3

La tercera grabación: **Carmen dirige la semana de La Placita desde Horario**. Parte de una semana vacía, copia la
anterior, la revisa por puesto, arregla un conflicto y un choque de disponibilidad, ajusta turnos en la "Vista por
horas", publica, ve el lado del personal, cubre una baja con un gig y termina en Horas y Pagos. La **Parte 2** (antes
`DEMO4.md`) muestra los perfiles nuevos: fotos, tipos de cocina y "Ver detalles". Setup, cuentas y Stripe en modo de
prueba son los de `DEMO.md` §1, §2 y §5; este archivo es solo el guion y su registro.

Status key: ✅ shown and working · ⚠️ works with a caveat · ⛔ blocked (reason given) · ⬜ not demoed yet

**Cuándo grabar.** Todo lo que pide la Parte 1 está construido: T1500–T1505 y M16 (T1600–T1604). Cada paso dice lo que
la app hace hoy. Graba el **lunes o el martes**: así "Copiar semana anterior" no omite días y las cifras de §2 B1,
B4, B5, C2 y D salen como están escritas (§1). Todo lo que pide la Parte 2 también está construido (M17: T1700–T1705).

**Pulido visual (M18, T1807–T1814).** No hay pasos nuevos: se ve solo al navegar. Lo que sale en cámara:
- El **hibisco** junto a "MeseroPR" en la barra lateral y en la barra del teléfono (todas las páginas con sesión).
- Las **fotos de "Ver detalles"** con el arco arriba a la izquierda, como el hero de la portada, y el hibisco en la
  esquina de abajo; también en las iniciales de quien no tiene fotos (§3 C, D).
- **Transiciones:** las páginas se funden al cambiar (la barra lateral no se mueve); la hoja "Ver detalles" sube en el
  teléfono y crece en la computadora; Siguiente / Anterior o deslizar mueven la tarjeta hacia ese lado.
- Botones que se hunden al tocarlos, tarjetas que se levantan un poco al pasar el ratón, la barra del menú en la
  página actual y esqueletos de carga con la forma de la página.
- **Horario:** al cambiar de semana la tabla se desliza hacia ese lado; un turno movido se desliza a su nuevo lugar;
  los avisos de disponibilidad y conflicto aparecen suavemente (§2 B, D, E).
- *Antes de grabar:* si Windows tiene apagados los **efectos de animación** (Configuración → Accesibilidad → Efectos
  visuales), la app respeta esa opción y no anima nada; enciéndelos para que se vea el movimiento.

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

- **Graba el lunes o el martes.** El gig del §2 H es el sábado de esta semana y tiene que estar en el futuro al
  publicarlo. "Copiar semana anterior" omite los turnos cuya copia caería en un día que ya pasó (T1504: "Omitidos por
  ser días que ya pasaron"). Desde el miércoles se omiten los turnos del martes de la semana pasada (4) y cambian las
  cifras de §2 B1, B4, B5 y C2; `node scripts/demo/demo3.mjs --dry-run` da la cuenta con la fecha de hoy.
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
| Andrés Medina | +1 787-555-0134 | Ayudante de mesa; pide el sábado libre (§2 H1) |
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
2. ⬜ **‹** (Semana anterior): 32 tarjetas "Confirmado", agrupadas por puesto (Anfitrión/a, Ayudante de mesa,
   Bartender, Cocinero/a, Mesero/a), totales por día y por persona. **Hoy** vuelve a la semana actual.

### B. Copiar semana anterior
1. ⬜ **Copiar semana anterior**. *Qué mirar:* "Copia lista. Los turnos copiados quedaron como borrador." y la lista
   **Creados: 31 · Abiertos por ocupación: 1 · No se pudieron copiar: 0** (la línea "Omitidos por ser días que ya
   pasaron" sale solo si hay días pasados; §1). Las tarjetas copiadas dicen "Pendiente".
2. ⬜ El sábado 17:00–23:00 de Bartender quedó en **Sin asignar**: Héctor está ocupado a esa hora (su gig en El Fogón).
   *Qué mirar:* la app no dice dónde está ocupado (privacidad: ni el nombre del otro restaurante ni la hora).
3. ⬜ La tabla muestra la disponibilidad que cada persona compartió con La Placita: los días disponibles salen
   sombreados y, al pasar el ratón o enfocar la celda con el teclado, dicen las horas ("Disponible 4:00 p. m.–12:00 a. m.");
   los días sin disponibilidad dicen "No disponible". La tarjeta del martes 17:00–23:00 de Valeria sale con
   **Conflicto** y el motivo **"Fuera de su disponibilidad"** (es el único conflicto de la copia).
   *Qué mirar:* la celda del sábado de Héctor dice "· ocupado", sin hora ni restaurante. El turno abierto del sábado
   no se marca: no tiene persona. Quien nunca compartió su disponibilidad diría "Sin disponibilidad compartida" bajo
   su nombre (aquí las 8 la compartieron).
4. ⬜ **Sugeridos** (T1601), para el choque de Valeria, con un clic. Abre la tarjeta del martes 17:00–23:00 de Valeria
   (el conflicto del punto 3). Bajo "Empleado", **Sugeridos** ordena al personal de Mesero/a libre a esa hora:
   1. **Ana Rodríguez**: "Disponible · 18 h esta semana · Fuera de su horario preferido" (su perfil de gigs prefiere
      sábado y domingo; si su perfil no existe, esa última parte no sale).
   2. **Ramón Báez**: "Disponible · 26 h esta semana · Solo 1 h de descanso" (sale a las 4:00 p. m. del turno de la
      mañana).
   3. **Valeria Cruz**: "Fuera de su disponibilidad · 16 h esta semana", con **Asignado** en vez del botón.

   **Asignar** junto a Ana → "Turno actualizado.", y la tarjeta pasa a su fila. *Qué mirar:* José, Héctor, Yesenia,
   Andrés y Camila no salen (otro puesto); nadie con el día libre o con un turno a esa hora aparece; los motivos nunca
   dicen dónde más trabaja alguien. Cada botón se lee "Asignar a Ana Rodríguez" con sus motivos (lector de pantalla) y
   funciona con Tab y Enter. Al final, "¿Nadie del equipo puede?" lleva a **Buscar personal de gigs en Cubrir turnos**,
   porque este turno ya tiene persona; en un turno abierto ese enlace dice **Publicar como gig** (§2 H3). Es el mismo
   arreglo que D2 a mano: si lo hiciste aquí, sáltate D2.
5. ⬜ **Sugerir semana** (T1602) para lo que queda sin asignar, antes de arreglar a mano. Valeria ya está arreglada
   (punto 4), así que queda el sábado de Bartender, 5:00–11:00 p. m., el que Héctor no puede cubrir (su gig en El
   Fogón). *Qué mirar:* la ventana **Sugerir semana** con una sola fila, **Bartender → Ana Rodríguez**, con los motivos
   **Disponible · 24 h esta semana · En su horario preferido**. Ana trabaja miércoles, jueves y viernes de 5:00 a 11:00
   p. m. (18 h), más el martes del punto 4 (6 h); su disponibilidad cubre el sábado y su perfil prefiere sábados. Nadie
   más sale: José tiene cocina el sábado de 4:00 a 11:00 p. m., Héctor está en el gig, y el resto no tiene bartender en
   su perfil. Sin "Nadie disponible". La casilla de Ana sale marcada: **Aplicar 1 turno** → "Turno asignado. Sigue como
   borrador hasta que publiques la semana." La tarjeta del sábado pasa a Ana y sigue **Pendiente**. Con este paso, D1 y
   E4 (el turno abierto del sábado) ya no tienen nada que arreglar: sáltalos.
   *Para ver una fila sin cubrir:* antes de Sugerir, crea un turno abierto de **Ayudante de mesa** el jueves 6:00–10:00
   p. m. (**Nuevo turno**, sin persona). Andrés y Héctor trabajan a esa hora (la copia del jueves) y ninguna persona libre
   tiene ese puesto: la ventana lo lista en **Nadie disponible: publícalo como gig**, con **Publicar como gig** junto al
   turno (T1603). Ese enlace lleva a `/offers/<id>?shift=<id>`, la misma página de §2 H3. El turno queda "Sin asignar"
   para esa página; E4 no lo usa.
   Las cifras se calcularon a mano desde `scripts/demo/demo3.mjs` y `scripts/demo/workers.mjs` (el perfil de Ana
   tiene Bartender y prefiere sábado y domingo): comprobarlas el día de la grabación.

### C. Revisar por puesto
1. ⬜ Filtro de puesto → **Bartender**: Héctor (jueves y viernes) y Ana (sábado, la de B5). **Cocinero/a**: José y
   Yesenia, sin huecos. **Todos los roles** para volver.
   *Qué mirar:* quien no tiene turnos esta semana sigue visible bajo cualquier puesto, para poder programarlo.
2. ⬜ Los totales por persona: Yesenia 36 h, José 35 h; Ana 30 h (18 de la copia, más el martes de B4 y el sábado de B5).

### D. Arreglar a mano (alternativa a B4 y B5)
Si ya hiciste B4 y B5, estos dos pasos ya no hacen falta; úsalos para ver el arreglo manual.
1. ⬜ **Conflicto:** abre la tarjeta abierta del sábado 17:00–23:00 (si no hiciste B5) → **Empleado: Héctor Rosado** →
   Guardar cambios. *Qué mirar:* "Esa persona ya tiene un turno a esa hora." (el Calendario de Héctor lo protege). Cierra
   sin guardar; este turno se arregla arrastrando en el §2 E4.
2. ⬜ **Choque de disponibilidad:** el martes 17:00–23:00 de Valeria, marcado "Fuera de su disponibilidad" (§2 B3);
   su martes no está sombreado ("No disponible"). Abre la tarjeta → **Empleado: Ana Rodríguez** → Guardar cambios.
   *Qué mirar:* "Turno actualizado."; la tarjeta pasa a la fila de Ana (su martes está sombreado, 4:00 p. m.–12:00 a. m.),
   sigue "Pendiente" y ya no dice Conflicto. Si Carmen pulsa **Publicar semana** antes de arreglarlo, la app primero
   lista el conflicto ("Conflictos antes de publicar": Valeria, martes, la hora y el motivo) con "Publicar de todos
   modos" y "Volver al horario": avisa, no bloquea.

### E. Vista por horas
1. ⬜ **Vista por horas** (la elección se recuerda en este navegador). Línea de 24 horas por persona, de 6:00 a 2:00.
   *Qué mirar:* el día de cada persona disponible sale sombreado con el texto de sus horas ("Disponible 4:00 p. m.–12:00
   a. m.", o "No disponible"), como en la vista Semana (T1604). El sombreado marca el día, no la franja exacta de
   horas. En el teléfono, la agenda marca las tarjetas de quien está disponible y lista **Disponibles** por día. La
   fila **Gigs** no se sombrea.
2. ⬜ **Arrastrar para crear:** en la fila "Sin asignar", el viernes de 18:00 a 22:00 → el editor se abre con esas
   horas → puesto **Mesero/a** → Crear turno. *Qué mirar:* "Turno creado.", tarjeta "Pendiente" sin persona.
3. ⬜ **Mover y estirar:** arrastra el miércoles de Yesenia una hora más tarde (11:00–17:00, dentro de su
   disponibilidad); estira el viernes de José de 23:00 a 23:30. *Qué mirar:* "Turno actualizado." en cada cambio; si
   algo falla, la tarjeta vuelve a su sitio y sale el mensaje.
4. ⬜ **Arrastrar un turno abierto a una persona:** el Mesero/a abierto del viernes 18:00–22:00 → a **Ramón** (almuerza
   ese día hasta las 16:00). Si no hiciste B5, el Bartender abierto del sábado → a la fila de **Ana** (libre esa noche);
   si lo hiciste, ese turno ya es de Ana y arrastrarlo a Héctor da el choque de abajo. *Qué mirar:* el turno sale de
   "Sin asignar" y pasa a la fila; arrastrarlo a Héctor da "Esa persona ya tiene un turno a esa hora." y la tarjeta vuelve.

### F. Publicar semana
1. ⬜ **Publicar semana**. *Qué mirar:* "Semana publicada."; "Pendiente" pasa a "Confirmado" (con persona) o "Abierto"
   (sin persona).
2. ⬜ Personal avisado: `.demo/logs/notifications.log` muestra "Tienes un turno nuevo" una vez por turno publicado con
   persona (SMS de consola y push); los borradores de las secciones B a E no avisaron a nadie (T1504). `relay.log`
   muestra `workforce.shift.published`.
3. ⬜ **Horas** (`/schedule/<id>/hours`): horas programadas por persona esta semana (cuenta solo turnos publicados).
4. ⬜ **›** se detiene en la última semana dentro de 3 meses, y el editor no deja una fecha posterior: "Solo puedes
   programar hasta 3 meses por adelantado." (T1503).

### G. El lado del personal
1. ⬜ Cerrar sesión → **Ana** (+1 787-555-0010) → **Mis turnos**: bajo La Placita, sus turnos de los próximos 14 días,
   con el martes y el sábado que Carmen le pasó. *Qué mirar:* solo ve sus turnos; la barra lateral solo tiene enlaces
   de empleado (sin grupo de restaurante).
2. ⬜ **Disponibilidad** (`/me/availability`): mar–sáb 16:00–24:00, compartida con La Placita. Es semanal: vale para
   esta semana y la próxima.
3. ⬜ **Calendario** (`/me/calendar`): copiar el enlace de suscripción (ICS) y añadirlo a un calendario (Google,
   Apple); el feed trae los turnos con el nombre del restaurante. **Revocar enlace** (rojo claro) lo invalida.
4. ⬜ **Héctor** (+1 787-555-0132) → **Calendario**: su feed trae el gig del sábado en El Fogón y sus turnos de La
   Placita. *Qué mirar:* **Mis turnos** solo lista La Placita: ese sitio muestra los gigs solo con un match confirmado
   en Marketplace, y el gig de El Fogón se creó sin match (§1).
   Después de H9, **Diego** también ve su gig en **Mis turnos**, en la sección **Gigs**, con el badge **Gig** y
   **Cómo llegar** (T1505).

### H. Alguien no puede ir → Publicar como gig → Diego
1. ⬜ **Andrés pide el sábado libre.** Andrés (+1 787-555-0134) → **Mis turnos** → pestaña **Días libres y cambios**
   (`/me/time-off`) → bajo La Placita, **Pedir días libres**: Desde = Hasta = el sábado, Motivo "Boda familiar" →
   **Pedir días libres**. *Qué mirar:* "Solicitud enviada. Tu encargado la revisará." Carmen recibe **"Nueva solicitud
   de tiempo libre"** ("Pidieron tiempo libre del … al …. Revísalo en Solicitudes."; en `notifications.log`, sin el
   motivo: el motivo solo lo ven Andrés y la dueña en la app). Carmen, en **Solicitudes del personal**
   (`/schedule/<id>/requests`): **Aprobar** ("Aprobada."). Andrés recibe **"Tiempo libre aprobado"** ("Aprobaron tu
   tiempo libre del … al …."); si Carmen rechaza, **"Tiempo libre no aprobado"** (T1604). Aprobar no cambia turnos: la tarjeta del sábado
   17:00–23:00 de Andrés sigue puesta. Carmen la pasa a **Empleado: Sin asignar** → Guardar cambios. *Qué mirar:* la
   tarjeta sube a "Sin asignar", estado "Abierto", y en Horario la fila de Andrés dice "Tiene el día libre aprobado"
   (T1600). Andrés recibe "Ya no estás asignado a un turno" solo si el turno ya estaba publicado: en un borrador no le
   llega nada, porque nunca se le avisó (T1504). Para mostrar el aviso, haz este paso después de "Publicar semana".
2. ⬜ **Turnos abiertos** (`/schedule/<id>/gaps`): el sábado lista 17:00–23:00 Ayudante de mesa.
3. ⬜ **Publicar como gig.** En el editor del turno abierto (o en Cubrir turnos → **Turnos abiertos del horario**)
   pulsa **Publicar como gig**. Se abre `/offers/<id>?shift=<id>` con este mismo turno, su puesto (Ayudante de mesa) y
   su hora. Confirma la tarifa: **$15.00/h** (si el puesto no tiene una tarifa sugerida, la escribes) → **Publicar como
   gig**. *Qué mirar:* no es un turno nuevo: es el mismo del horario. Aparece en `/gigs` con la paga estimada, y el
   editor dice "Publicado como gig. Las solicitudes y la cancelación están en Ofertas."
4. ⬜ **Cubrir turnos** (`/fill-gaps/<id>`): el anuncio del sábado y la lista ordenada con motivos. *Qué mirar:* Diego
   (Ayudante de mesa, disponible el sábado por la noche). Pedro también es ayudante, pero su mínimo es $18/h: no
   debería salir para un gig de $15/h (`DEMO.md` §2). **Ver detalles** abre el perfil de Diego.
5. ⬜ **Héctor**, ocupado en El Fogón, abre el gig en `/gigs`: "Ya tienes un turno a esa hora." bajo el botón, y
   **Aplicar** desactivado (T1501). *Qué mirar:* el mensaje no dice con quién ni dónde. Si lo intenta igual (por ejemplo
   desde otra pestaña), la solicitud o la aceptación de una oferta se rechaza con el mismo mensaje.
6. ⬜ **Diego** (+1 787-555-0015) aplica: "Solicitud enviada."
7. ⬜ Carmen en `/offers/<id>`: tarjeta "Diego V." (foto, ★ o "Nuevo", puestos) → **Aceptar**. *Qué mirar:*
   `relay.log` con `marketplace.match.confirmed`; "Ver teléfono" en la reserva (permiso BOOKING, queda en
   `ContactAccessLog`).
8. ⬜ Horario, semana actual: el turno del sábado (el que publicaste como gig en el punto 3) aparece en la fila **Gigs**
   con Diego, no en "Sin asignar". No hay turno nuevo que cancelar. Arrastrarle otro turno da "Las personas de gigs solo
   trabajan el turno que aceptaron…". Antes de que Carmen acepte a nadie, **cancelar la publicación** en Ofertas
   devuelve el turno a **Sin asignar**, como abierto.
9. ⬜ **Diego** → `/applications` (Mis solicitudes) → **Turnos confirmados**: el gig del sábado trae **Cómo llegar**
   con "Calle Falsa 123, Local 2, San Juan, PR 00901" y **Abrir en mapas** (Google Maps en otra pestaña, con el pin
   de La Placita). *Qué mirar:* antes de que Carmen lo aceptara, en `/gigs` y en "Ver detalles", solo salía el
   municipio (San Juan); lo ve desde la reserva hasta 24 h después del turno. El personal de La Placita lo ve en
   **Mis turnos**, encima de sus turnos. El gig también sale en **Mis turnos** de Diego, en la sección **Gigs**, con el
   badge **Gig** y **Cómo llegar** (T1505). Carmen lo cambia en **Configuración** → "Ubicación (privada)": dirección
   completa o pin ("Usar mi ubicación actual" o pegar las coordenadas de Google Maps), al menos uno de los dos.
   Si la reserva se acaba de confirmar y aún no sale, recarga: llega con el evento `marketplace.match.confirmed`.

### I. Horas y Pagos
1. ⬜ **Horas**: Ana tiene 30 h (18 de la copia, más el martes de B4 y el sábado de B5); Diego aparece con sus 6 h del
   gig, las del mismo turno del sábado (H3), no de uno nuevo.
2. ⬜ **Pagos del gig.** Mueve el gig de Diego al pasado en vez de esperar: es el gig más próximo (el de Héctor empieza
   una hora después), así que `node scripts/demo/shift-gig.mjs --minutes -<n> --dry-run` y luego sin `--dry-run`, con
   `<n>` = minutos hasta el sábado 17:00 más 60 (`DEMO.md` §1). Luego `/ratings/<id>` → **Marcar como trabajado** →
   Pagos → "Horas por confirmar" → **Confirmar horas** → cargo a la tarjeta de prueba 4242 → "Pagado".

### J. Detrás de cámaras (terminal)
- `node scripts/demo/setup.mjs --demo3 --dry-run` antes de la toma: el plan con las fechas del día.
- `relay.log`: `core.membership.activated` (las 6 personas nuevas), `calendar.availability.updated`,
  `workforce.shift.assigned` / `.published`, `marketplace.match.confirmed`.
- `relay.log` también: `workforce.time_off.requested` / `.approved` (§2 H1), sin el motivo en el evento.
- `notifications.log`: "Tienes un turno nuevo", "Tu turno cambió", "Ya no estás asignado a un turno", "Nueva solicitud
  de tiempo libre", "Tiempo libre aprobado".

## 3. Parte 2 — Perfiles: fotos, tipos de cocina y Ver detalles

Antes `DEMO4.md`. Los perfiles nuevos (M17): tipos de cocina, más fotos, el menú y la hoja "Ver detalles" para dueños y
trabajadores. Las imágenes son placeholders dibujados en local (sin descargas ni token de Blob): la demo las guarda, y
las fotos que se suban durante la demo, en `.demo/blobs/`.

Todo está construido (T1700–T1705). Lo nuevo desde la primera versión de esta parte: "Sobre mí" visible para los
restaurantes y sin teléfonos (B3, C3), la descripción del restaurante en la hoja del gig (D3), los perfiles del
personal en Equipo (C6), los motivos y filtros de cocina (F) y la ubicación privada en Configuración (A0).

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
0. ⬜ Configuración → **Ubicación (privada)**: ya está llena desde que Marisol creó el restaurante (`DEMO2.md` §2 D
   pide la dirección completa con código postal o el pin). *Qué mirar:* borrar el código postal y guardar da "Añade el
   código postal para completar la dirección."; un pin fuera de la isla da "El pin tiene que estar en Puerto Rico.".
   **Ver el pin en el mapa** abre Google Maps en otra pestaña. Nadie más la ve: ni el tablero de gigs, ni `/r/<slug>`,
   ni "Ver detalles"; solo el equipo y las personas de gigs contratadas (§2 H9).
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
3. ⬜ **Sobre mí** (T1705): bajo el campo, "Hasta 1000 caracteres. No incluyas números de teléfono: los restaurantes te
   contactan por la app." Sofía escribe "Cocinera de línea. Llámame al 787-555-0199" → guardar. *Qué mirar:* se
   rechaza con "No incluyas números de teléfono en «Sobre mí». Los restaurantes te contactan por la app." Quita el
   número → guardar. Su "Sobre mí" ahora lo ven los restaurantes (sección C3); el teléfono solo sale por "Ver teléfono"
   con un permiso de contacto.

### C. Dueña: solicitudes, "Ver detalles" y los botones de decisión
1. ⬜ Carmen publica un gig en `/offers` como en `DEMO2.md` §2 A (Cocinero/a, mañana 6–10 PM, $18/h).
2. ⬜ Ana y Sofía aplican con **Aplicar** (en el tablero de gigs o en la hoja del gig).
3. ⬜ Carmen abre las solicitudes del anuncio y toca **Ver detalles** en la primera: el carrusel de fotos (deslizar,
   flechas, puntos; "Foto 2 de 3"), todas sus etiquetas de cocina y **Sobre mí** (T1705: "Mesera y bartender. Rápida
   en servicio de barra los fines de semana." si es Ana; el de Sofía, el que guardó en B3, sin teléfono).
4. ⬜ **Siguiente** y **Anterior** recorren las solicitudes (la tarjeta se desliza hacia ese lado), y la URL guarda la
   abierta (`?detalle=<id>`). Deslizar
   solo navega; nada se decide deslizando.
5. ⬜ Decide con los botones: **Aceptar** en una solicitud. Esc cierra la hoja y vuelve a la misma posición.
6. ⬜ **Equipo** (`/team/<id>`) → **Ver detalles** en Ana: su perfil de trabajadora (fotos, puestos, cocinas, Sobre mí)
   aunque nunca haya tenido una oferta con La Placita (T1705). En alguien del personal de DEMO3 sin perfil de gigs, por
   ejemplo Valeria: "Este empleado todavía no tiene un perfil de trabajador con fotos." y los datos de su fila.
   *Qué mirar:* ningún teléfono en la hoja; "Ver teléfono" sigue en la fila, con su permiso.

### D. Trabajador: "Ver detalles" de un gig, las fotos y el menú
1. ⬜ Ana, con sesión, en `/gigs`: el gig de La Placita de Carmen → **Ver detalles**. Desliza el carrusel "Fotos del
   lugar" (dos fotos), o usa las flechas y los puntos. *Qué mirar:* el marco con el arco arriba a la izquierda y el
   hibisco en la esquina (M18).
2. ⬜ **Ver menú** abre la foto del menú a tamaño completo. **Acercar** / **Alejar** (dos dedos en el teléfono).
3. ⬜ De vuelta en la hoja: la política de propinas y la **descripción del restaurante** (T1705; antes solo salía en
   `/r/<slug>`). También sin sesión: la descripción es pública, las fotos no.

### E. La página pública `/r/la-placita-sj01`
1. ⬜ **Sin sesión**: se ven los tipos de cocina (Comida criolla, Comida típica); las fotos del lugar y el menú no (no
   se sirven subidas a visitantes sin sesión), y el logo muestra iniciales, como en `DEMO.md` §3 A.
2. ⬜ **Con sesión** como Ana: las dos fotos del lugar y el menú, y también los tipos de cocina.

### F. Motivos de cocina y filtros (T1703)
1. ⬜ **Trabajos para ti** (`/for-you`) como Ana: el gig de Carmen muestra el motivo **"Comida criolla, como tu
   experiencia"** (Ana conoce Comida criolla y Bar y coctelería; La Placita sirve Comida criolla y Comida típica).
   *Qué mirar:* la cocina compartida solo sube un poco el orden; nunca esconde un gig ni cuenta en contra.
2. ⬜ Tablero `/gigs`: el filtro **Tipo de cocina** → Comida criolla deja los gigs de La Placita (en la URL,
   `?cuisine=CRIOLLA`). Sin filtro vuelven todos.
3. ⬜ **Buscar personal** como Carmen: el mismo filtro **Tipo de cocina**. En **Cubrir turnos**, para el gig de
   Cocinero/a de la sección C, la sugerencia de José (cocinero; conoce Comida criolla y Parrilla) dice **"Conoce comida
   criolla"**; si José no sale (ya trabaja a esa hora), busca el motivo en cualquier sugerencia que comparta cocina. *Qué mirar:* en Buscar personal el filtro reduce la lista,
   pero la cocina no cambia el orden (esa lista se ordena por calificación).

### G. Detrás de cámaras (terminal)
- `node scripts/demo/setup.mjs --dry-run` lista los placeholders y las filas (antes de la toma).
- `.demo/logs/relay.log`: `core.restaurant.updated` de La Placita lleva sus tipos de cocina y las URL de las fotos a
  marketplace.
- `.demo/blobs/`: los placeholders, y las fotos subidas en las secciones A y B (carpeta de la demo, no el Blob store).

### H. Momentos nuevos (opcional; arreglos T1815–T1822)
Antes de la toma: La Placita tiene descripción (Configuración) y hay un gig abierto de Cocinero/a el **domingo 13 de
diciembre, 4:00–8:00 p. m.**, cuando Ana y José están libres y disponibles (el de §3 F1 y F3).
1. ⬜ **Aplicar desde la tarjeta** (T1816): Sofía, con sesión, en `/gigs` toca **Aplicar** en la tarjeta del gig del
   domingo → "Solicitud enviada." sin salir del tablero. En un gig que choca con su turno (Ana, miércoles o sábado), la
   tarjeta y la hoja "Ver detalles" dicen "Ya tienes un turno a esa hora." y Aplicar queda desactivado.
2. ⬜ **La oferta dice qué es el trabajo** (T1821): Carmen le ofrece un turno a Héctor; Héctor, en **Mis solicitudes**
   → "Ofertas para ti": La Placita (enlace a su página), el puesto, el día y la hora, y "Pago estimado", antes de
   Aceptar/Rechazar. *Qué mirar:* el SMS guardado dice "La Placita te ofrece un turno de … el …, a $…/h." Solo las
   ofertas nuevas llevan estos datos; la de la mañana del 8 de diciembre muestra el texto genérico.
3. ⬜ **Avisos recientes** (T1822): Héctor abre **Notificaciones**: el punto del menú lateral marca avisos sin leer;
   la lista "Avisos recientes" (uno por aviso, el más nuevo primero, "Nuevo" en los no leídos) enlaza a cada página.
   Al abrirla, el punto se apaga. Las preferencias siguen debajo.
4. ⬜ **Cubrir turnos desde el menú** (T1820): Carmen toca **Cubrir turnos** en el menú lateral y llega a las
   sugerencias (`/fill-gaps/<id>`); Turnos abiertos (en Horario) también enlaza ahí.
5. ⬜ **"No seleccionada"** (T1818): tras aceptar a una persona en un gig, las otras solicitudes dicen "No
   seleccionada" (antes "Vencida"), para Carmen y para quien aplicó. *Ojo:* en la toma de la sección C salió "Vencida".
6. ⬜ **Arrastrar a otra fila** (T1815): en la **Vista por horas**, arrastra un turno de una persona a otra, a "Sin
   asignar" y a la fila Gigs (sale el aviso de gigs). La vista Semana no arrastra: se edita con un clic.

## 4. Estado de los candidatos (T1500–T1505 y M16)

Lo resuelto va tachado con la tarjeta que lo cerró; lo que sigue abierto está marcado.
1. ~~**Publicar como gig desde un turno abierto.**~~ **Resuelto (T1505):** el editor y Cubrir turnos ("Turnos abiertos
   del horario") publican el mismo turno como gig, `/offers/<id>?shift=<id>`; no se crea otro (§2 B5, H3, H8).
2. ~~**Días libres y cambios de turno sin pantalla.**~~ **Resuelto (T1505):** `/me/time-off` y Solicitudes del personal
   en Horario (§2 H1, `DEMO.md` §3 D2–D3). **Avisos resueltos (T1604):** la dueña recibe cada solicitud; quien pide,
   la decisión; en un cambio, el compañero al que se lo piden. **Encargados (T1605):** los MANAGER también reciben
   las solicitudes y pueden Aprobar/Rechazar; su propia solicitud la decide otra persona ("Otra persona del equipo
   debe decidir tu solicitud.").
3. ~~**El dueño no ve la disponibilidad del personal fuera de la tabla.**~~ **Resuelto (T1600 + T1604):** la vista
   "Semana", la "Vista por horas" y la agenda del teléfono sombrean la disponibilidad y marcan conflictos (§2 B3, E1).
   En la "Vista por horas" el sombreado es por día, no por franja de horas.
4. ~~**A quien se le quita un turno no se le avisa.**~~ **Resuelto (T1504):** a la persona que sale de un turno publicado
   le llega "Ya no estás asignado a un turno". Un borrador no avisa, porque nunca se le avisó (§2 H1, D2).
5. ~~**Los borradores llegan al personal antes de publicar.**~~ **Resuelto (T1504):** los borradores no avisan; un aviso
   por turno sale en "Publicar semana" (§2 F2), y Mis turnos no lista borradores. **Decidido (T1604,
   `docs/architecture.md`):** un borrador con persona sigue reservando su tiempo en el Calendario, para que nadie la
   reserve dos veces mientras Carmen planifica; nadie más lo ve (otros restaurantes solo ven "ocupado"). **Choque
   de un borrador (T1606):** la persona recibe "Turno pendiente con un choque" ("Hay un turno pendiente de publicar
   el … en tu restaurante que choca con otro compromiso tuyo."), y la dueña y los encargados "Choque con un turno
   pendiente". En este guion no pasa (la copia deja abierto el sábado de Héctor en vez de chocar).
6. ~~**Los gigs no salen en Mis turnos.**~~ **Resuelto (T1505):** los gigs confirmados salen con el badge Gig y "Cómo
   llegar" (§2 H9, G4). El gig de El Fogón de Héctor no tiene match, así que sigue fuera.
7. ~~**Copia y días pasados.**~~ **Resuelto (T1504):** la copia omite los días que ya pasaron y lo cuenta (§1, §2 B1).
8. ~~**Nombres de puesto distintos.**~~ **Resuelto (T1504):** `POSITION_LABELS` es la única fuente: "Ayudante de mesa" y
   "Anfitrión/a" en todas partes.
9. ~~**workers.mjs y los días.**~~ **Resuelto (T1504):** comentarios corregidos (0 = lunes; [5, 6] = sábado y domingo).
   Los datos no cambiaron.

## 5. Run log
_(vacío: añade una fila por corrida, como en `DEMO.md` §6)_
