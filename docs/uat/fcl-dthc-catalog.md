# DTHC automático FCL (FLOW-081)

## Preparación

- Aplicar `20261203120000_fcl_dthc_catalog.sql` primero en una base aislada.
- Ejecutar `supabase/tests/fcl_dthc_catalog.sql` y las regresiones
  `fcl_initial_agent_selection.sql`, `air_consolidated_agent_selection.sql` y
  `quotation_commercial_options.sql`. El runner `scripts/validate-audit-sql.mjs`
  incluye la nueva suite. Todas usan fixtures con rollback.
- Verificar RLS con Pricing/Admin activos, Ventas, usuario inactivo, anon y otra
  empresa. La revisión de código y las pruebas de interfaz no sustituyen esto.
- Publicar aplicación y migración coordinadamente: el comparativo llama la
  nueva RPC `select_agent_quote_with_dthc`. No publicar solo el frontend.

## Configuración comercial

En **Catálogos → DTHC por naviera**, registrar los costos reales confirmados:
naviera marítima del catálogo, tipo de contenedor, puerto específico o todos,
moneda, ISV explícito y fechas de vigencia. No hay importes precargados ni margen
automático. La venta inicial es igual al costo unitario; la cantidad y el ISV se
calculan por línea. Una tarifa específica de puerto tiene prioridad sobre la
general. Se rechazan vigencias activas superpuestas en un mismo alcance.

Los cambios del catálogo no recalculan cotizaciones existentes por sí solos.
Una nueva selección de agente consulta las tarifas vigentes a la fecha de
selección en Honduras. La naviera se compara por código o nombre exacto,
ignorando mayúsculas y espacios externos; no hay coincidencias aproximadas.

## Recorrido autenticado

1. Crear una cotización FCL con varios tipos y cantidades de contenedores en
   `quotation_containers`. Agregar una tarifa de agente con la naviera configurada.
2. Seleccionarla desde Cards y desde Tabla. Verificar un DTHC por tipo, su
   cantidad, moneda, costo, venta al costo, ISV y totales en Pricing y PDF.
3. Repetir selección: no duplicar cargos. Cambiar de naviera: actualizar los
   automáticos intactos, conservando los IDs por tipo de contenedor.
4. Ajustar manualmente venta, notas o ISV del DTHC. Repetir selección/cambiar
   naviera: conservar los cargos y mostrar advertencia de revisión. Si una línea
   automática fue editada, el conjunto DTHC queda a revisión manual para evitar
   una actualización parcial con cargos de distintas navieras.
5. Ingresar DTHC manual antes de seleccionar agente: conservar íntegro, avisar
   y no añadir automáticos. Verificar también entrega local y otros cargos.
6. Probar tarifa ausente, vencida, futura, inactiva, naviera ambigua y tipo de
   contenedor sin cobertura. Avisar sin inventar costo cero ni cargar solo una
   parte de los contenedores. Si había automáticos intactos de la selección
   anterior, retirarlos y avisar; los manuales no se retiran.
7. Cambiar cantidades manteniendo composición del flete compatible: actualizar
   cantidad DTHC. Si cambia la composición del flete, respetar el bloqueo
   existente y revisar primero los cargos; no evitar esa protección.
8. Confirmar que opciones comerciales ofrecidas y sus PDFs permanecen congelados,
   y que LCL, FTL y Aéreo Consolidado no reciben DTHC automáticos de este catálogo.

Los ajustes locales de DTHC en la tabla comparativa siguen siendo referencias de
comparación. El cargo aplicado al seleccionar se obtiene del catálogo central;
para excepciones comerciales, editar la línea de Pricing después de cargarla.

## Evidencia y límites de esta entrega

TypeScript, build, verificador financiero y 746 pruebas Node pasaron. Se ejercitó
el componente real del catálogo con cliente Supabase sustituido y datos ficticios
en Chrome a 1280, 768 y 390 px: alta/edición, costo cero, fechas y ausencia de
desbordamiento. No es evidencia de Supabase, RLS o UAT autenticado.

La migración y la suite SQL pasaron en el stack Supabase local
`sarierp_gerencia20261104`, dentro de una transacción con rollback. También
pasaron `fcl_initial_agent_selection.sql`, `air_consolidated_agent_selection.sql`
y `quotation_commercial_options.sql`, con la migración presente y rollback.
Se comprobaron RLS por empresa, bloqueo de selección de otra empresa, roles,
inactividad, anon, superposición de vigencias y reversión de selección/cargos.

El historial registrado del stack local llega al 05/11/2026 y contiene objetos
posteriores aplicados fuera de ese historial; un ensayo de replay completo se
detuvo ante una columna ya existente y se revirtió. Estos resultados certifican
la migración DTHC y los flujos probados sobre ese stack, no un replay limpio de
todo el repositorio. No se aplicaron cambios persistentes ni se desplegó la
aplicación. Quedan pendientes la activación en el ambiente destino y UAT real.
