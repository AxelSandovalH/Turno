-- Giro 'venue' (restaurante con reservas, beach club, bar o club nocturno): mesas por zona, reservas por noche
-- y cartelera de eventos. Correr SOLA, antes del 067: un valor nuevo del enum no se puede usar en la misma transacción.
alter type business_type add value if not exists 'venue';
