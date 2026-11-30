-- AI-01: metadatos de columnas de las tablas publicas (sin leer datos) para scripts/generate-ai-catalog.mjs.
select c.table_name, bool_or(c.column_name='tenant_id') has_tenant,
  string_agg(c.column_name||':'||c.data_type, ', ' order by c.ordinal_position) cols
from information_schema.columns c
join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
where c.table_schema='public' group by c.table_name order by c.table_name;
