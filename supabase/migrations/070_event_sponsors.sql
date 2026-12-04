-- Patrocinadores de un evento: solo logo y nombre (alt), en el orden en que se muestran.
-- Formato: [{"name": "Patrocinador", "logo": "/events/sponsors/patrocinador.png"}]
alter table events add column if not exists sponsors jsonb not null default '[]'::jsonb;
