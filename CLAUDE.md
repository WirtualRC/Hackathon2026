# CLAUDE.md

Информационная система мониторинга логистической инфраструктуры предприятия (хакатон 2026, 3 дня, 3 разработчика). 3D-диспетчерская в браузере. Данные с датчиков генерирует симулятор внутри бэкенда.

`landing/` — отдельный промо-сайт продукта «Ракурс» для заказчиков (задачи L-xx в [tasks/L-landing.md](tasks/L-landing.md)). Он **не импортирует** код из `frontend/` и не ходит в бэкенд, у него свои зависимости (GSAP, Lenis, R3F) и своя светлая дизайн-система.

**Полный план, контракт данных и распределение задач — в [PLAN.md](PLAN.md). Пошаговые задачи для агента (F-xx, A-xx, B-xx, C-xx, Z-xx) и протокол их выполнения — в [tasks/README.md](tasks/README.md).** Получив задачу по ID или роли, следуй этому протоколу. Перед изменением API, WebSocket-сообщений или моделей БД сверься с разделом 3 PLAN.md. Если изменение расходится с контрактом, сначала скажи об этом пользователю.

Приоритет проекта — **эффектное и стабильное демо на ноутбуке**, а не продакшен-надёжность. Не усложняй: никаких микросервисов, очередей, кешей и абстракций «на будущее».

## Стек

- **backend/** — Python 3.12, FastAPI, SQLAlchemy 2.0 async (asyncpg), Alembic, Pydantic v2, Shapely, NetworkX, `tzdata` (zoneinfo на Windows). Зависимости через `uv`, Python 3.12 закреплён в `backend/.python-version`.
- **БД** — PostgreSQL + TimescaleDB (hypertables для телеметрии). PostGIS **не используем**: геометрия хранится в JSONB, считается через Shapely.
- **frontend/** — React + TypeScript + Vite, Mantine (тёмная тема), Zustand, TanStack Query, React Router, ECharts, three.js через @react-three/fiber + drei + postprocessing.
- **Запуск** — Docker Compose (`db`, `backend`, `frontend`).

## Команды

> Структура каталогов — PLAN.md §4. Если команды изменятся, обнови этот раздел.

```bash
# БД для разработки (если 5432 занят локальным PostgreSQL — DB_PORT=5433 и порт в URL в .env)
docker compose up -d db

# Бэкенд (из backend/)
uv sync
uv run alembic upgrade head
uv run python -m app.seed.seed          # загрузить enterprise.json + пользователей (--reset: очистить всё)
uv run python -m app.seed.generate_enterprise   # перегенерировать enterprise.json (--preview out.svg)
uv run uvicorn app.main:app --reload    # http://localhost:8000, docs: /docs
uv run python scripts/ws_probe.py --n 5 --token <jwt> [--filter checkpoint,incident]   # сообщения /ws/live
uv run python -m scripts.incident_stats --minutes 50 [--check]   # инциденты по типам за N мин симуляции
uv run python -m scripts.fake_history --minutes 60 --clear   # синтетическая телеметрия до SIM_START (без симулятора)
uv run python -m scripts.telegram_check [--send]   # проверить TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_IDS (--send — тестовое сообщение)
uv run pytest                           # тесты @db идут на TEST_DATABASE_URL, без БД пропускаются
uv run ruff check . && uv run ruff format .

# Фронтенд (из frontend/)
npm install
npm run dev                             # http://localhost:5173, прокси /api и /ws → :8000
npm run dev:mock                        # то же без бэкенда: мир, live-поток и история из src/mock
npm run gen:api                         # TS-типы из OpenAPI бэкенда (бэкенд должен быть запущен)
npm run lint && npm run build && npm test   # lint = oxlint, test = vitest

# Промо-сайт (из landing/), независим от диспетчерской
npm install
npm run dev                             # http://localhost:5174 (?motion=0 — без анимаций, ?stats=1 — FPS)
npm run lint && npm run build && npm test
npm run capture                         # кадры диспетчерской в public/media (нужны uvicorn + `npx vite --port 5175` во frontend/), --video — ролик облёта
node scripts/review.mjs --intro 1,3,6 --scroll 0.17,0.55 --els '#order'   # скриншоты лендинга для проверки

# Презентация для защиты (из presentation/), подробности — presentation/README.md
npm install
npm run record                          # ролики и скриншоты в media/ (нужны uvicorn, `npx vite --port 5175` во frontend/, лендинг :5174, ffmpeg)
npm run build                           # Ракурс.pptx (Morph, автозапуск видео, анимации — пост-обработкой XML)
npm run render                          # слайды в .render/*.png через PowerPoint (COM) для проверки

# Всё целиком, как на демо
docker compose up --build               # диспетчерская — http://localhost:8080, лендинг — :8090
                                        # backend на старте: миграции + seed --reset (SEED_RESET=0 — сохранить данные)
```

MCP для Claude Code: `.mcp.json` подключает `postgres` ([postgres-mcp](https://github.com/crystaldba/postgres-mcp) через `uvx`, только чтение) к dev-БД. Если БД на 5433, добавь в `.claude/settings.local.json` строку `"env": {"DB_PORT": "5433"}`.

Пользователи по умолчанию после seed: `admin` / `dispatcher` / `security` (пароли в `.env.example`).

## Архитектура

```
simulator (1 Гц) ──► core/bus ──┬─► core/state (текущее состояние в памяти)
                                ├─► rules/engine ──► incidents (БД) ──► bus
                                ├─► storage/writer (пакетная запись в hypertables)
                                └─► api/ws ──► WebSocket /ws/live ──► frontend store/live
REST /api/* — справочники (CRUD), история, аналитика, инциденты, демо-сценарии
```

- Симулятор, движок правил, writer и Telegram-бот (`app/notify`, только при заданном токене) — фоновые asyncio-задачи, запускаются в `lifespan` в `app/main.py`. Всё работает в одном процессе.
- Компоненты общаются **только через `core/bus.py`**. Симулятор не знает о WebSocket и БД, правила не знают о симуляторе. Это позволит потом заменить симулятор на MQTT.
- Изменения справочников через CRUD публикуют `config_changed`. Симулятор перечитывает мир, фронт перезапрашивает данные.

## Инварианты (не нарушать)

- **Координаты:** `x` на восток, `y` на север, в метрах, локальные. `floor` начинается с 1, `0` означает улицу. Перевод в three.js (`Vector3(x, max(floor-1, 0)*floorHeight, -y)`) — **только** в `frontend/src/scene/coords.ts`. Курс `heading`: радианы, 0 = восток, против часовой; `rotation.y = heading`, модели смотрят в +X.
- **Время:** всё берётся из часов симуляции `core/clock.py`, никогда не используй `datetime.now()` в доменной логике. В БД `timestamptz` UTC, в WebSocket и кадрах истории epoch ms, в REST ISO 8601.
- **Единицы:** км/ч, °C, %, кВт / кВт·ч.
- **WebSocket-контракт:** Pydantic-схемы в `backend/app/schemas/ws.py` и TS-типы в `frontend/src/api/wsTypes.ts` меняются **в одном коммите**. REST-типы на фронте не пишем руками, генерируем через `npm run gen:api`.
- **Роли** (`admin` / `dispatcher` / `security`) проверяются на бэкенде через dependency `require_role`. Скрытие на фронте — только UX.
- **Инциденты:** для пары `(type, объект)` одновременно открыт максимум один инцидент. Повторные срабатывания обновляют существующий.
- **Офлайн-демо:** никаких CDN, внешних тайлов, шрифтов и моделей по сети. Все ассеты лежат в репозитории (`frontend/src/assets/`, `frontend/public/`). Единственное исключение — Telegram-уведомления (`app/notify`): они выключены, пока `TELEGRAM_BOT_TOKEN` пуст, и без сети только пишут предупреждения в лог.
- `main` всегда должен запускаться.

## Соглашения по коду

### Python
- Везде async: асинхронные сессии SQLAlchemy, никаких блокирующих вызовов в event loop.
- Аннотации типов обязательны. Стиль SQLAlchemy 2.0: `Mapped[...]`, `mapped_column`.
- ORM-модели (`app/models/`) и Pydantic-схемы (`app/schemas/`) разделены. Роутеры тонкие, логика в сервисах или модулях домена.
- Перечисления (типы датчиков, инцидентов, ролей) — `StrEnum` в одном месте (`app/models/enums.py`). Значения совпадают с PLAN.md §3.
- Любое изменение моделей идёт через миграцию Alembic (`uv run alembic revision --autogenerate -m "..."`), проверь сгенерированный файл. Hypertables создаются через `op.execute("SELECT create_hypertable(...)")`.
- Случайность в симуляторе — через `random.Random(seed)` из конфига, чтобы прогоны были воспроизводимы.
- Линтер и форматтер — `ruff`.

### TypeScript / React
- `strict` режим, без `any`. Функциональные компоненты и хуки.
- Живые данные (позиции, значения датчиков) хранятся в Zustand и **не** проходят через React state в 3D-сцене. Компоненты сцены читают их в `useFrame` через `useLiveStore.getState()`, иначе 1 Гц тиков × N объектов убьют FPS.
- Плавность движения: рендер с задержкой ~1 с и интерполяция между буферизованными состояниями (`scene/interpolation.ts`).
- Сцена одинаково рисует LIVE и историю. Источник данных выбирается через стор (`store/live.ts` / `store/replay.ts`), а не ветвлением в компонентах.
- Много одинаковых объектов (маркеры, люди) — через `InstancedMesh` / `<Instances>`.
- Серверные данные REST загружаются через TanStack Query, без ручных `useEffect` + `fetch`.
- REST — через `api/client.ts` (`api`, `unwrap`): openapi-fetch с токеном, на 401 — `logout()`. Типы — `api/generated.ts` (`npm run gen:api`, бэкенд запущен); `api/sceneTypes.ts` и `api/historyTypes.ts` — короткие алиасы над ним. Модели ответов на бэкенде наследуют `ResponseModel` (`app/schemas/base.py`), иначе поля со значением по умолчанию станут необязательными в TS.
- UI-компоненты берутся из Mantine. Свои стили только там, где Mantine не хватает.
- **Dev-мок** (`npm run dev:mock`, `src/mock/`): мир, live-поток и история без бэкенда по контракту §3. Динамический импорт мока — только с проверкой `import.meta.env.MODE === 'mock'` прямо на месте импорта, иначе мок попадёт в prod-бандл. В мок-режиме пользователь — admin без логина (`store/auth.ts`).
- Сцена и виджеты читают данные только через `DataSource` (`store/source.ts`): `getSource()` в `useFrame`, `useSourceVersion()` в React (≤ 1 раз/с). Применение WS-сообщений — чистые редьюсеры `store/liveState.ts`, общие для live и истории (`store/replay.ts`).
- Подписи и тултипы над сценой — `scene/screenLabels.ts` (`useScreenAnchor`), **не** drei `<Html>` (теряет подписи под StrictMode).
- В `useFrame` не мутировать значения из `useMemo`/хуков (линтер React Compiler): материалы и объекты держать в `ref` или модульных константах.
- Windows: имена файлов не должны различаться только регистром (`heatmap.ts` и `Heatmap.tsx` ломают сборку).
- ECharts: модульная сборка `lib/echarts.ts`, компонент `widgets/EChart.tsx` (импорт `echarts-for-react/esm/core`).
- Dev-параметры URL для проверки и скриншотов: `?speed=10` (мок), `?look=x,y,дистанция`, `?select=vehicle:3`, `?enter=2&floor=1`, `?replay=20`, `?hour=22`, `?tour=1`, `?track=3`, `?layers=heatmap,tracks`, `?stats=1`, `?fx=0`, `?demo=1` (открыть демо-панель, она же `Ctrl+Shift+D` для admin).

### Общее
- Идентификаторы, комментарии в коде и коммиты на английском. **Весь текст интерфейса на русском.**
- Ветки: `feat/...`, `fix/...`. Коммиты небольшие, по смыслу.
- Не добавляй новые зависимости без явной причины. Если добавляешь — скажи об этом.
- После выполнения задачи отметь её чекбокс в `tasks/*.md` и соответствующий пункт PLAN.md §6, если он закрыт (`[ ]` → `[x]`).
- После больших изменений/добавлений обновляй файлы .gitignore, claude.md и plan.md если понадобится.