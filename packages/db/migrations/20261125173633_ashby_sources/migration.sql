-- Доски вакансий компаний на Ashby (П12 плана ashby): платформа и 22 источника коннектора ashby.
-- Ключ — адрес доски из jobs.ashbyhq.com/адрес в нижнем регистре, имя источника и company в
-- настройках — название компании: в ответе Ashby его нет. Интервал — 50 минут, как у остальных
-- бесплатных источников (0021): tick раз в час опрашивает каждую доску. Адреса сверены вручную
-- 25 ноября 2026: доска отвечает, в jobUrl и текстах вакансий — эта компания. Все источники
-- включены: ближайший tick возьмёт их. Платформу и источник, которые уже есть, не трогаем.
INSERT INTO "platforms" ("id", "name") VALUES ('ashby', 'Ashby')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
INSERT INTO "sources" ("connector", "key", "platform", "name", "config", "interval_minutes")
SELECT 'ashby', "key", 'ashby', "name", jsonb_build_object('company', "name"), 50
FROM (VALUES
  ('perplexity', 'Perplexity'),
  ('skelar', 'SKELAR'),
  ('humanoid', 'Humanoid'),
  ('solidgate', 'Solidgate'),
  ('hostinger', 'Hostinger'),
  ('mapbox', 'Mapbox'),
  ('ruby-labs', 'Ruby Labs'),
  ('webflow', 'Webflow'),
  ('goteleport', 'Teleport'),
  ('gr8-tech', 'GR8 Tech'),
  ('holywater', 'HOLYWATER'),
  ('inworld-ai', 'Inworld AI'),
  ('luminai', 'Luminai'),
  ('gismart', 'Gismart'),
  ('tempo-io', 'Tempo Software'),
  ('restream', 'Restream'),
  ('obrio', 'OBRIO'),
  ('datafold', 'Datafold'),
  ('quicknode', 'QuickNode'),
  ('recraft', 'Recraft'),
  ('chattermill', 'Chattermill'),
  ('3commas', '3Commas')
) AS "boards" ("key", "name")
ON CONFLICT ("connector", "key") DO NOTHING;
