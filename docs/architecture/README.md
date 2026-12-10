# Архитектура

Исходники архитектурных документов: Markdown и диаграммы Mermaid (`.mmd`). Одна папка — одна тема,
её текст в `README.md`.

- [ingestion-schema](ingestion-schema/README.md) — схема базы: доски вакансий API и вакансия.
- [api-boards-services](api-boards-services/README.md) — сервисы домена досок API.
- [effect-guidelines](effect-guidelines/README.md) — как организовывать код на Effect: сервисы, функции, слои, границы.

## Как читать

`pnpm docs:build` собирает страницы в `docs/architecture/.build/` (в git не попадает). Открыть
`docs/architecture/.build/index.html` в браузере. Страницы рисуют Markdown и Mermaid в браузере,
поэтому нужен интернет.

## Как писать

- Правь только исходники: `*.md` и `*.mmd`.
- Диаграмма — отдельный файл `.mmd` рядом с `README.md`. В тексте её место — строка
  `@diagram <файл>.mmd`.
- ER — Mermaid `erDiagram`, последовательности — `sequenceDiagram`, компоненты C4 — `flowchart` с
  `subgraph` на границы.
- Публичные сигнатуры на TypeScript — в папке `api/` темы, по файлу на пакет: агент читает их, страница не показывает.
  Людям API объясняют карточки компонентов в `README.md`.
