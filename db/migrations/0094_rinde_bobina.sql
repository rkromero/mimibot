-- Bobina: 100 kg rinden unos 95.000 paquetes y cuestan USD 1.400. Corrige los mails
-- ya cargados, estén en bloques o convertidos a HTML. Primero la tabla de e4.
UPDATE "mails"
SET "contenido" = replace(replace(replace(replace(replace(replace(replace("contenido"::text,
      '["10.000", "$300"]', '["10.000", "USD 0,14"]'),
      '["30.000", "$100"]', '["30.000", "USD 0,05"]'),
      '["100.000", "$30"]', '["95.000", "USD 0,015"]'),
      '>100.000<', '>95.000<'),
      '>$300<', '>USD 0,14<'),
      '>$100<', '>USD 0,05<'),
      '>$30<', '>USD 0,015<')::jsonb,
    "updated_at" = now()
WHERE "clave" = 'e4' AND "contenido"::text LIKE '%$3.000.000%';
--> statement-breakpoint
UPDATE "mails"
SET "contenido" = replace(replace("contenido"::text,
      '$3.000.000', 'USD 1.400'),
      'julio de 2026', 'diciembre de 2026')::jsonb,
    "updated_at" = now()
WHERE "clave" IN ('m2', 'e4', 'v7') AND "contenido"::text LIKE '%$3.000.000%';
