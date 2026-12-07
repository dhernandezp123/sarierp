-- Plantillas editables para que Pricing solicite tarifas LCL/FCL a agentes
-- (español e inglés). Mismo texto que el respaldo DEFAULT_EMAIL_TEMPLATES de
-- src/lib/email-templates.ts; tests/agent-rate-request.test.mjs verifica la
-- paridad. Se siembran para cada empresa sin sobrescribir ediciones previas.
-- Las variables {{...}} las calcula src/lib/agent-rate-request.ts.

insert into public.email_templates (tenant_id, template_key, nombre, descripcion, asunto, cuerpo)
select tenant.id, seed.template_key, seed.nombre, seed.descripcion, seed.asunto, seed.cuerpo
from public.tenants tenant
cross join (values
  ($tpl$solicitud_tarifas_agente_es$tpl$, $tpl$Solicitud de tarifas a agentes (español)$tpl$,
   $tpl$Correo que Pricing envía a los agentes para pedir tarifas LCL/FCL. Se genera desde el comparativo de Pricing; el alcance y las direcciones dependen del Incoterm y de la operación.$tpl$,
   $tpl$Solicitud de tarifas {{modalidad}} | {{origen}} → {{destino}} | Ref. {{referencia}}$tpl$,
   $tpl$Estimado agente,

Por favor compartir sus mejores tarifas para el siguiente embarque:

Referencia: {{referencia}}
Modalidad: {{modalidad}}
Operación: {{operacion}}
Incoterm: {{incoterm}}
Origen: {{origen}}
Puerto de carga (POL): {{puerto_origen}}
Destino: {{destino}}
Puerto de descarga (POD): {{puerto_destino}}
Dirección de recolección: {{direccion_recoleccion}}
Dirección de entrega: {{direccion_entrega}}
Naviera preferida: {{naviera_preferida}}

DETALLE DE LA CARGA
Mercancía: {{mercancia}}
{{detalle_carga}}
Peso bruto total: {{peso_total}}
Volumen total: {{volumen_total}}
Detalle de empaque: {{detalle_empaque}}
Carga peligrosa (IMO/UN): {{carga_peligrosa}}
Apilable: {{apilable}}
Fecha de carga lista: {{fecha_carga_lista}}

ALCANCE A COTIZAR
{{alcance}}

Favor indicar moneda y base de cobro, naviera, ruta y transbordo, tiempo de tránsito, próximo ETD, vigencia de la tarifa, días libres en destino, exclusiones y condiciones. Detallar por separado cualquier cargo adicional.

Saludos cordiales,
{{firma}}$tpl$),
  ($tpl$solicitud_tarifas_agente_en$tpl$, $tpl$Solicitud de tarifas a agentes (inglés)$tpl$,
   $tpl$Versión en inglés de la solicitud de tarifas LCL/FCL a agentes. Se genera desde el comparativo de Pricing; el alcance y las direcciones dependen del Incoterm y de la operación.$tpl$,
   $tpl$Rate request {{modalidad}} | {{origen}} → {{destino}} | Ref. {{referencia}}$tpl$,
   $tpl$Dear partner,

Please share your best rates for the following shipment:

Reference: {{referencia}}
Mode: {{modalidad}}
Operation: {{operacion}}
Incoterm: {{incoterm}}
Origin: {{origen}}
Port of loading (POL): {{puerto_origen}}
Destination: {{destino}}
Port of discharge (POD): {{puerto_destino}}
Pickup address: {{direccion_recoleccion}}
Delivery address: {{direccion_entrega}}
Preferred carrier: {{naviera_preferida}}

CARGO DETAILS
Commodity: {{mercancia}}
{{detalle_carga}}
Total gross weight: {{peso_total}}
Total volume: {{volumen_total}}
Packing details: {{detalle_empaque}}
Dangerous goods (IMO/UN): {{carga_peligrosa}}
Stackable: {{apilable}}
Cargo ready date: {{fecha_carga_lista}}

SCOPE TO QUOTE
{{alcance}}

Please indicate currency and rate basis, carrier, routing and transshipment, transit time, next ETD, rate validity, free days at destination, exclusions and conditions. Please itemize any additional charges separately.

Best regards,
{{firma}}$tpl$)
) as seed(template_key, nombre, descripcion, asunto, cuerpo)
on conflict (tenant_id, template_key) do nothing;
