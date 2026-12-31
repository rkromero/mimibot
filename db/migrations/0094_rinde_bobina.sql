-- La compra mínima de bobina pasa a 100 kg (unos 95.000 paquetes): corrige la
-- última fila de la tabla del mail e4, esté en bloques o ya convertido a HTML.
UPDATE "mails"
SET "contenido" = replace(replace(replace("contenido"::text,
      '["100.000", "$30"]', '["95.000", "$32"]'),
      '>100.000<', '>95.000<'),
      '>$30<', '>$32<')::jsonb,
    "updated_at" = now()
WHERE "clave" = 'e4'
  AND ("contenido"::text LIKE '%["100.000", "$30"]%' OR "contenido"::text LIKE '%>100.000<%>$30<%');
