# 00 · Фундамент (F-xx)

Делается первым и строго последовательно. Пока фундамент не готов, роли A, B и C не начинают. Ориентир по времени — первые 2–3 часа дня 1.

---

### F-01 · Каркас репозитория и docker-compose с БД
- [ ] Выполнено

> Файлы созданы и закоммичены. Осталась проверка `docker compose up -d db` (на машине разработки не было Docker).

**Роль:** все · **Приоритет:** M · **Зависит от:** — · **День:** 1

**Цель.** Структура каталогов, общие конфиги и PostgreSQL с TimescaleDB, поднимаемый одной командой.

**Файлы.**
- `backend/`, `frontend/`, `docker/db/init/` (каталоги)
- `docker-compose.yml`
- `docker/db/init/01-test-db.sql`
- `.env.example`
- `.gitignore` (дополнить), `.gitattributes`, `.editorconfig`

**Шаги.**
1. `docker-compose.yml`, пока только сервис `db`:
   - образ `timescale/timescaledb:latest-pg16`;
   - переменные `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` из `.env` со значениями по умолчанию (`${POSTGRES_USER:-logistics}` и т. п.);
   - порт `${DB_PORT:-5432}:5432`, named volume `pgdata`;
   - монтирование `./docker/db/init:/docker-entrypoint-initdb.d:ro`;
   - healthcheck `pg_isready -U $$POSTGRES_USER`.
2. `01-test-db.sql`: `CREATE DATABASE logistics_test;`. Это отдельная база для pytest.
3. `.env.example`:
   ```
   POSTGRES_USER=logistics
   POSTGRES_PASSWORD=logistics
   POSTGRES_DB=logistics
   DB_PORT=5432
   DATABASE_URL=postgresql+asyncpg://logistics:logistics@localhost:5432/logistics
   TEST_DATABASE_URL=postgresql+asyncpg://logistics:logistics@localhost:5432/logistics_test
   JWT_SECRET=change-me-in-prod
   JWT_TTL_HOURS=12
   SIM_ENABLED=true
   SIM_START=07:45
   SIM_SPEED=1
   SIM_SEED=42
   SIM_TZ=Europe/Moscow
   ADMIN_PASSWORD=admin
   DISPATCHER_PASSWORD=dispatcher
   SECURITY_PASSWORD=security
   ```
4. `.gitignore`: дописать `node_modules/`, `frontend/dist/`, `.env`, `*.local`, `.vite/`, `.pytest_cache/`, `.ruff_cache/`, `.venv/`.
5. `.gitattributes`: `* text=auto eol=lf`, а для `*.png *.glb *.jpg *.woff *.ttf` — `binary`. Без этого файлы, которые попадают в Docker, ломаются на Windows из-за CRLF.
6. `.editorconfig`: utf-8, lf, отступ 4 для `*.py`, 2 для остального.

**Готово, когда.**
- `docker compose up -d db` поднимает здоровый контейнер.
- В `logistics` и `logistics_test` доступно расширение TimescaleDB.

**Проверка.**
```bash
cp .env.example .env
docker compose up -d db
docker compose ps        # db: healthy
docker compose exec db psql -U logistics -d logistics_test -c "CREATE EXTENSION IF NOT EXISTS timescaledb; SELECT extversion FROM pg_extension WHERE extname='timescaledb';"
```

**Не делать.** Сервисы `backend` и `frontend` в compose пока не добавлять, это задача Z-03.

---

### F-02 · Каркас бэкенда
- [x] Выполнено

**Роль:** все · **Приоритет:** M · **Зависит от:** F-01 · **День:** 1

**Цель.** Запускаемое FastAPI-приложение с конфигом, линтером и тестами.

**Файлы.** `backend/pyproject.toml`, `backend/app/__init__.py`, `backend/app/main.py`, `backend/app/config.py`, `backend/tests/conftest.py`, `backend/tests/test_health.py`.

**Шаги.**
1. `pyproject.toml`, Python `>=3.12`, управление через `uv`.
   - Зависимости: `fastapi`, `uvicorn[standard]`, `sqlalchemy[asyncio]`, `asyncpg`, `alembic`, `pydantic-settings`, `shapely`, `networkx`, `pyjwt`, `pwdlib[argon2]`.
   - Dev-группа: `pytest`, `pytest-asyncio`, `httpx`, `ruff`, `websockets`.
2. Настройки ruff: `line-length = 100`, `select = ["E","F","I","UP","B","ASYNC","SIM"]`, `target-version = "py312"`. Настройки pytest: `asyncio_mode = "auto"`, `testpaths = ["tests"]`, маркер `db` для тестов, которым нужна БД.
3. `config.py`: класс `Settings(BaseSettings)` со всеми переменными из `.env.example`. `env_file=("../.env", ".env")`, чтобы файл находился и при запуске из `backend/`. Функция `get_settings()` кешируется через `lru_cache`.
4. `main.py`: `app = FastAPI(title="Logistics Monitor", lifespan=lifespan)`. `lifespan` пока пустой с TODO-комментарием про фоновые задачи. Роутер `/api` с `GET /api/health → {"status": "ok"}`.
5. Тест `test_health.py` через `httpx.AsyncClient(transport=ASGITransport(app=app))`.

**Готово, когда.** `uv sync` проходит, тесты и ruff зелёные, `/api/health` отвечает, `/docs` открывается.

**Проверка.**
```bash
cd backend
uv sync
uv run pytest
uv run ruff check . && uv run ruff format --check .
uv run uvicorn app.main:app --port 8000   # в фоне, затем:
curl http://localhost:8000/api/health
```

**Не делать.** `passlib` не использовать: он не поддерживается и ломается с новыми `bcrypt`. Пароли хешируем через `pwdlib`.

---

### F-03 · Каркас фронтенда
- [x] Выполнено

**Роль:** все · **Приоритет:** M · **Зависит от:** F-01 · **День:** 1

**Цель.** Vite + React + TS проект, в котором уже работают Mantine (тёмная тема) и R3F.

**Файлы.** `frontend/*` (сгенерировано Vite), `frontend/vite.config.ts`, `frontend/postcss.config.cjs`, `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/theme.ts`, `frontend/.prettierrc`.

**Шаги.**
1. `npm create vite@latest frontend -- --template react-ts`.
2. Зависимости:
   - `@mantine/core @mantine/hooks @mantine/notifications @tabler/icons-react`
   - `zustand @tanstack/react-query react-router`
   - `three @react-three/fiber @react-three/drei @react-three/postprocessing`
   - `echarts echarts-for-react`
   - `openapi-fetch`
   - `@fontsource-variable/inter`
3. Dev-зависимости: `@types/three postcss postcss-preset-mantine postcss-simple-vars openapi-typescript vitest prettier`.
4. **Совместимость:** мажорная версия `@react-three/fiber` должна соответствовать React (R3F 9 ↔ React 19). Проверь `npm ls react`: в дереве должна быть одна версия.
5. `vite.config.ts`: прокси `/api → http://localhost:8000` и `/ws → ws://localhost:8000` (`ws: true`).
6. `theme.ts`: `createTheme({ primaryColor: 'cyan', fontFamily: 'Inter Variable, sans-serif', ... })`. `MantineProvider` с `defaultColorScheme="dark"` и `forceColorScheme="dark"`, плюс `Notifications`. Шрифт подключается через `import '@fontsource-variable/inter'` — локально, без Google Fonts.
7. `App.tsx`: полноэкранный `<Canvas>` с вращающимся кубом и поверх него Mantine-заголовок «Диспетчерская». Это проверка того, что R3F и Mantine работают вместе.
8. npm-скрипты: `dev`, `build`, `lint`, `test` (`vitest run`), `format`, `gen:api` (`openapi-typescript http://localhost:8000/openapi.json -o src/api/generated.ts`).
9. Один тривиальный vitest-тест, чтобы `npm test` проходил.

**Готово, когда.** `npm run build`, `npm run lint` и `npm test` проходят. В `npm run dev` виден вращающийся куб и тёмный заголовок, в консоли нет ошибок.

**Проверка.**
```bash
cd frontend
npm install
npm run build && npm run lint && npm test
npm run dev   # открыть http://localhost:5173 (человек или браузерный инструмент)
```

**Не делать.** Не подключать шрифты и иконки с CDN. Не использовать Tailwind: стили только через Mantine и CSS-модули.

---

### F-04 · Контракт в коде
- [x] Выполнено

**Роль:** все · **Приоритет:** M · **Зависит от:** F-02, F-03 · **День:** 1

**Цель.** Перечисления и WebSocket-сообщения из PLAN.md §3 существуют в коде одинаково на бэкенде и фронтенде. С этого момента роли работают параллельно, опираясь на эти файлы.

**Файлы.** `backend/app/models/enums.py`, `backend/app/schemas/__init__.py`, `backend/app/schemas/ws.py`, `frontend/src/api/wsTypes.ts`, `backend/tests/test_contract_sync.py`.

**Шаги.**
1. `enums.py` — `StrEnum`. Значения строго по PLAN.md §3:
   `BuildingType`, `RoomType`, `ZoneType`, `VehicleType`, `EnergyType`, `VehicleStatus`, `SensorType`, `SensorStatus`, `IncidentType`, `IncidentSeverity`, `IncidentStatus`, `UserRole`, `AccessDirection`, `ShiftType`, `AccessReaderRole` (`turnstile` / `building_entrance` / `room`).
2. `schemas/ws.py` — Pydantic v2:
   - `VehicleState`, `SensorState`
   - `AccessEvent` (`ts, employee_id, card_id, sensor_id, room_id | None, building_id, direction, granted`)
   - `CheckpointEvent` (`ts, sensor_id, plate, vehicle_id | None, direction, recognized, allowed`)
   - `IncidentDTO` (поля таблицы `incidents` из PLAN.md §3.3, время в epoch ms)
   - сообщения `SnapshotMessage`, `TickMessage`, `AccessMessage`, `CheckpointMessage`, `IncidentMessage`, `ConfigChangedMessage`, у каждого `type: Literal[...]`
   - `WsMessage = Annotated[Union[...], Field(discriminator="type")]`
   - Время везде `int` (epoch ms). Ключи `presence` — строковые `room_id` плюс специальный ключ `"outdoor"` (люди на территории вне зданий).
3. `wsTypes.ts` — те же типы на TypeScript: строковые union-типы для enum и discriminated union `WsMessage`. Сверху комментарий: «Mirror of backend/app/schemas/ws.py — change both in one commit».
4. `test_contract_sync.py` — дешёвая защита от расхождения. Тест читает `frontend/src/api/wsTypes.ts` и проверяет, что каждое значение каждого enum из `enums.py` встречается в файле как строковый литерал `'value'` или `"value"`, и что каждое значение поля `type` WS-сообщений тоже есть в файле.

**Готово, когда.** Тест синхронизации проходит, `npm run build` проходит (типы компилируются в strict-режиме).

**Проверка.**
```bash
cd backend && uv run pytest tests/test_contract_sync.py && uv run ruff check .
cd ../frontend && npm run build
```

---

### F-05 · Ядро: часы, шина, состояние, присутствие
- [x] Выполнено

**Роль:** все · **Приоритет:** M · **Зависит от:** F-04 · **День:** 1

**Цель.** Общая инфраструктура, на которую опираются симулятор (B), WebSocket и writer (A). Всё здесь — чистая логика, БД не нужна, всё покрывается тестами.

**Файлы.** `backend/app/core/{__init__,clock,bus,state,presence,access}.py`, `backend/tests/core/test_{clock,bus,state,presence,access}.py`.

**Шаги.**
1. **`clock.py`** — класс `SimClock`:
   - `__init__(start: datetime, speed: float)`;
   - `now() -> datetime` (tz-aware UTC), `now_ms() -> int`;
   - `speed` (свойство), `set_speed(speed)` — пересчитывает опорную точку, чтобы время не прыгало;
   - внутри используется `time.monotonic()`.
   - `parse_sim_start(value: str, tz: str) -> datetime` принимает `"now"`, `"HH:MM"` (сегодня в `SIM_TZ`) или ISO-строку.
   - Модульный синглтон: `init_clock(settings)` / `get_clock()`.
2. **`bus.py`** — класс `EventBus`:
   - константы топиков: `TICK`, `ACCESS`, `CHECKPOINT`, `INCIDENT`, `CONFIG_CHANGED`;
   - `publish(topic, payload)` синхронный и неблокирующий;
   - `add_sync_handler(topic, fn)` — синхронные обработчики вызываются **внутри** `publish` до постановки в очереди. Так `LiveState` всегда свежее асинхронных потребителей;
   - `subscribe(*topics, maxsize=1000) -> Subscription` — асинхронный итератор `(topic, payload)` с методом `close()`. При переполнении очереди выбрасывается самое старое сообщение и увеличивается счётчик `dropped`, публикатор никогда не блокируется;
   - синглтон `get_bus()`.
3. **`presence.py`** — чистая функция перехода:
   - `PersonLocation = OffSite | Outdoor | InRoom(room_id)` (dataclasses);
   - `next_location(current, event: AccessEvent, reader_role: AccessReaderRole, corridor_of: Callable[[building_id, floor], room_id]) -> PersonLocation`. Учитываются только `granted=True` события. Правила:
     - `turnstile` + `in` → `Outdoor`; `turnstile` + `out` → `OffSite`;
     - `building_entrance` + `in` → `InRoom(коридор 1-го этажа здания)`; `building_entrance` + `out` → `Outdoor`;
     - `room` + `in` → `InRoom(room_id)`; `room` + `out` → `InRoom(коридор этажа этой комнаты)`.
   - `build_presence_map(locations: dict[employee_id, PersonLocation]) -> dict[str, list[int]]` с ключом `"outdoor"`.
   - Эта же функция используется в истории (A-09). **Логику не дублировать.**
   - *Реализовано:* у `next_location` есть ещё аргумент `room_floor: Callable[[room_id], floor]` (для `room` + `out` нужен этаж комнаты, а в `AccessEvent` его нет). Справочник — `PresenceIndex` (`reader_roles`, `room_floors`, `corridors`), его методы `corridor_of` / `room_floor` передаются в `next_location`. Шина: топики = `type` WS-сообщений, payload — готовая модель из `schemas/ws.py`.
4. **`access.py`** — `is_access_allowed(group, reader_role, room_id, building_id, at: datetime, tz) -> bool`:
   - время доступа проверяется по окну группы `time_from`–`time_to`, окно может переходить через полночь;
   - доступ в комнату — если она в `allowed_room_ids`;
   - вход в здание — если здание в `allowed_building_ids` или в группе есть хоть одна комната этого здания;
   - турникет — разрешён всем с активной картой во временном окне.
   - Работает на простых dataclass / dict, без ORM.
5. **`state.py`** — класс `LiveState`:
   - `vehicles: dict[int, VehicleState]`, `sensors: dict[int, SensorState]`, `locations: dict[int, PersonLocation]`, `open_incidents: dict[int, IncidentDTO]`, `last_tick_ts`;
   - `apply_tick`, `apply_access` (использует `presence.next_location`, роль считывателя и коридоры берёт из переданного ему справочника), `apply_incident` (закрытые инциденты удаляются из `open_incidents`);
   - `snapshot() -> SnapshotMessage`;
   - `attach(bus)` регистрирует синхронные обработчики;
   - синглтон `get_state()`;
   - справочник для presence (роли считывателей, коридоры этажей) задаётся через `set_world_index(...)`. Его вызывает симулятор (B-04) после загрузки мира.

**Готово, когда.** Все тесты в `tests/core/` проходят. Покрыты:
- монотонность часов и смена скорости без скачка;
- доставка сообщений нескольким подписчикам и отсутствие блокировки при переполнении;
- все переходы присутствия (таблица из шага 3);
- окно доступа через полночь;
- `snapshot` после серии `tick` и `access`.

**Проверка.**
```bash
cd backend && uv run pytest tests/core -q && uv run ruff check .
```

**Не делать.** Не использовать `datetime.now()` нигде, кроме создания стартового момента в `parse_sim_start`.
