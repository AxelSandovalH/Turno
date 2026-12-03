-- Detalles de eventos gratuitos con folio que van en la página y en los WhatsApp.
alter table events add column if not exists schedule_note text;  -- p. ej. "Llegada y colecta: 6:15 a. m. Reto: 7:00 a 8:00 a. m."
alter table events add column if not exists entry_note text;     -- p. ej. "un juguete nuevo, no bélico y sin pilas"
alter table events add column if not exists raffle_note text;    -- p. ej. "más de 15 premios"
alter table events add column if not exists maps_url text;       -- pin de Google Maps
alter table events add column if not exists contact_note text;   -- contacto del evento
