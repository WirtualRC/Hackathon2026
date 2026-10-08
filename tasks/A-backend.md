# A · Бэкенд-ядро и данные (A-xx)

Зона ответственности: БД, миграции, REST API, авторизация, WebSocket, хранение и выдача истории, аналитика. На фронтенде: API-клиент, логин, админка, страница аналитики.

---

## День 1

### A-01 · Слой БД и async Alembic
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** F-05 · **День:** 1

**Цель.** Подключение к БД, сессии, миграции и тестовая БД для pytest.

**Файлы.** `backend/app/db/{__init__,base,session}.py`, `backend/alembic.ini`, `backend/alembic/env.py`, `backend/alembic/versions/0001_timescaledb.py`, `backend/tests/conftest.py`.

**Шаги.**
1. `base.py`: `class Base(DeclarativeBase)` с `MetaData(naming_convention=...)` (стандартные ix / uq / ck / fk / pk). Миксин `TimestampMixin` с полями `created_at`, `updated_at` (`server_default=func.now()`).
2. `session.py`: `create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)`, `async_sessionmaker(expire_on_commit=False)`, FastAPI-dependency `get_session()`.
3. `alembic init -t async alembic`. В `env.py` взять URL из `get_settings()`, `target_metadata = Base.metadata` и импортировать `app.models` (там `__init__` импортирует все модели).
4. Первая миграция `0001`: `op.execute("CREATE EXTENSION IF NOT EXISTS timescaledb")`.
5. `conftest.py`:
   - фикстура уровня сессии прогоняет `alembic upgrade head` на `TEST_DATABASE_URL`;
   - фикстура `db_session` выполняет `TRUNCATE ... RESTART IDENTITY CASCADE` по всем таблицам после каждого теста;
   - тесты с БД помечаются `@pytest.mark.db`;
   - если БД недоступна, такие тесты пропускаются с понятным сообщением, а не падают.

**Готово, когда.** `alembic upgrade head` проходит на обеих БД. Пустой `alembic revision --autogenerate` не находит изменений.

**Проверка.**
```bash
cd backend
uv run alembic upgrade head
uv run alembic check          # "No new upgrade operations detected"
uv run pytest -q
```

---

### A-02 · Модели справочников
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-01 · **День:** 1

**Цель.** Все справочные таблицы из PLAN.md §3.3 и миграция для них.

**Файлы.** `backend/app/models/{__init__,building,room,zone,vehicle,employee,access_group,sensor,user,site_config}.py`, новая миграция.

**Шаги.**
1. Стиль SQLAlchemy 2.0: `Mapped[...]` и `mapped_column`. Перечисления хранятся как `Enum(..., native_enum=False, length=32)`: varchar упрощает миграции.
2. Геометрия хранится в JSONB как `list[list[float]]`: `footprint` у здания, `polygon` у помещения и зоны.
3. Таблицы и особенности:
   - `buildings` — `code` уникальный, `floors`, `floor_height`, `color`, `type`;
   - `rooms` — FK на building с `ondelete=CASCADE`; `floor`, `type`, `capacity`, `access_level` (0–2), `code` уникальный;
   - `zones` — `code` уникальный (на него ссылаются узлы дорог `parking`), `floor` (0 = улица), `speed_limit` nullable, `allowed_vehicle_types` (JSONB-список);
   - `vehicles` — `code` и `plate` уникальны, `home_zone_id` FK nullable;
   - `employees` — `card_id` уникальный, FK на `access_group_id` и `workplace_room_id`, `shift`;
   - `access_groups` — `allowed_room_ids` и `allowed_building_ids` (JSONB-списки), `time_from` и `time_to` (`Time`);
   - `sensors` — `building_id` и `room_id` nullable, `x`, `y`, `floor`, `config` (JSONB, по умолчанию `{}`);
   - `users` — `login` уникальный, `password_hash`, `role`, `full_name`, `is_active`;
   - `site_config` — `key` (PK, varchar), `value` (JSONB). Здесь хранятся `site` (имя, размеры) и `roads` (граф дорог).
4. Связи `relationship()` только там, где они реально нужны: `Building.rooms`.
5. `alembic revision --autogenerate -m "reference tables"`. Проверь файл глазами: enum должны быть varchar, FK названы по naming convention.

**Готово, когда.** Миграция применяется, `alembic check` чист. Тест `@db` создаёт здание с комнатой, читает обратно и проверяет каскадное удаление.

**Проверка.** `uv run alembic upgrade head && uv run alembic check && uv run pytest -q`

---

### A-03 · Модели телеметрии и инцидентов, hypertables
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-02 · **День:** 1

**Цель.** Таблицы для потока данных и инцидентов. Телеметрия хранится в TimescaleDB hypertables.

**Файлы.** `backend/app/models/{telemetry,incident}.py`, новая миграция.

**Шаги.**
1. **Важно про TimescaleDB:** любой PK или уникальный индекс hypertable обязан включать колонку времени. Поэтому:
   - `vehicle_positions`: PK `(vehicle_id, ts)`; поля `x, y, floor, heading, speed, energy_level, status`;
   - `sensor_readings`: PK `(sensor_id, ts)`; поля `value` (float, nullable), `payload` (JSONB), `status`;
   - `access_events`: PK `(id, ts)`, `id` — `BigInteger` + `Identity()`; поля из PLAN.md §3.3;
   - `checkpoint_events`: PK `(id, ts)`, аналогично.
2. Индексы: `(vehicle_id, ts DESC)`, `(sensor_id, ts DESC)`, `(employee_id, ts DESC)`, `(room_id, ts DESC)` у `access_events`. Объявляй их в моделях через `Index(...)`, чтобы autogenerate их видел.
3. `incidents` — обычная таблица:
   - все поля из PLAN.md §3.3;
   - плюс `dedup_key` (varchar, индекс) и `acknowledged_at` (nullable);
   - `comments` — JSONB-список `{user_id, user_name, ts, text}`;
   - индексы `(status)`, `(started_at)`, `(dedup_key, status)`.
4. После autogenerate **вручную допиши** в миграцию для каждой из 4 таблиц телеметрии:
   ```python
   op.execute("SELECT create_hypertable('vehicle_positions', 'ts', chunk_time_interval => INTERVAL '1 hour', create_default_indexes => FALSE)")
   ```
   `create_default_indexes => FALSE` нужен, чтобы Timescale не создавал свой индекс, о котором не знает Alembic. Иначе `alembic check` будет предлагать его удалить.
5. В `downgrade` достаточно `drop_table`.

**Готово, когда.**
- `SELECT hypertable_name FROM timescaledb_information.hypertables` возвращает 4 таблицы.
- `alembic check` чист.
- Тест `@db` вставляет 1000 строк в `vehicle_positions` через `insert(...).values(list_of_dicts)` и читает их обратно.

**Проверка.**
```bash
uv run alembic upgrade head && uv run alembic check
docker compose exec db psql -U logistics -c "SELECT hypertable_name FROM timescaledb_information.hypertables;"
uv run pytest -q
```

---

### A-04 · API сцены
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-02 (для ручной проверки с данными — B-02) · **День:** 1

**Цель.** Одним запросом отдать фронтенду всё, что нужно для построения 3D-сцены.

**Файлы.** `backend/app/schemas/scene.py`, `backend/app/api/scene.py`, подключение в `main.py`, `backend/tests/api/test_scene.py`.

**Шаги.**
1. `GET /api/scene` → `SceneDTO`:
   - `site` — `{name, width, height}` из `site_config`;
   - `buildings[]`, у каждого вложенный `rooms[]`;
   - `zones[]`;
   - `roads` — `{nodes:[{id,x,y,kind,ref?}], edges:[[a,b]]}`;
   - `sensors[]`;
   - `vehicles[]` — справочные данные, без позиций;
   - `employees[]` — кратко: `id, full_name, position, department`.
2. `GET /api/roads` — только граф дорог.
3. Запросы выполняются параллельно в одной сессии, без N+1: `selectinload(Building.rooms)`.
4. Пока без авторизации. Её добавит A-07.

**Готово, когда.** Тест `@db` с маленьким набором данных проверяет структуру ответа. После B-02 на реальном seed ответ < 300 мс и < 1 МБ.

**Проверка.** `uv run pytest tests/api/test_scene.py`; после B-02: `curl -s localhost:8000/api/scene | python -m json.tool | head -50`.

---

### A-05 · WebSocket-хаб `/ws/live`
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** F-05 · **День:** 1

**Цель.** Раздача живого потока всем клиентам. Сериализация выполняется один раз на сообщение, а медленный клиент не тормозит остальных.

**Файлы.** `backend/app/api/ws.py`, `backend/app/main.py` (lifespan), `backend/scripts/ws_probe.py`, `backend/tests/api/test_ws.py`.

**Шаги.**
1. Класс `ConnectionHub`: множество подключений, `connect` / `disconnect`, `broadcast(text: str)`. Рассылка идёт через `asyncio.gather` с `asyncio.wait_for(ws.send_text(...), 1.0)` на каждого клиента. Клиенты с ошибкой или таймаутом отключаются.
2. Эндпоинт `@router.websocket("/ws/live")`: `accept` → отправить `get_state().snapshot().model_dump_json()` → дальше только держать соединение (`receive_text` в цикле с обработкой `WebSocketDisconnect`).
3. Фоновая задача `run_broadcaster()`:
   - подписывается на `TICK, ACCESS, CHECKPOINT, INCIDENT, CONFIG_CHANGED`;
   - каждый payload — Pydantic-модель сообщения из `schemas/ws.py`;
   - `text = payload.model_dump_json()` один раз, затем `hub.broadcast(text)`.
4. `lifespan` в `main.py`: `get_state().attach(get_bus())` и запуск broadcaster как `asyncio.Task`; при остановке задача отменяется.
5. `scripts/ws_probe.py`: подключается через библиотеку `websockets`, печатает тип и краткое содержимое первых N сообщений (`--n 5`, `--token`).
6. Тест: `TestClient(app)` → `websocket_connect("/ws/live")` → первое сообщение `snapshot`; затем тест публикует в шину `TickMessage` и получает его.

**Готово, когда.** Тест проходит. С запущенным симулятором (после B-04) `ws_probe` показывает `snapshot`, а затем `tick` раз в секунду.

**Проверка.** `uv run pytest tests/api/test_ws.py`; после B-04: `uv run python scripts/ws_probe.py --n 5`.

**Не делать.** Не сериализовать сообщение отдельно для каждого клиента. Не держать общий lock на время отправки.

---

### A-06 · Пакетная запись телеметрии
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-03, F-05 · **День:** 1

**Цель.** Весь поток из шины сохраняется в hypertables, не мешая циклу симуляции.

**Файлы.** `backend/app/storage/{__init__,writer}.py`, lifespan в `main.py`, `backend/tests/storage/test_writer.py`.

**Шаги.**
1. `TelemetryWriter`:
   - подписан на `TICK`, `ACCESS`, `CHECKPOINT`;
   - копит строки в 4 буфера: позиции транспорта (все из tick), показания датчиков (из tick, только изменившиеся), события доступа, события КПП;
   - `flush` выполняется раз в 1 с или при 5000 строк. Каждая таблица пишется через `session.execute(insert(Model), rows)` одной транзакцией.
2. Транспорт со статусом `offline` не пишем: он за территорией.
3. При ошибке БД — `logger.exception`, буфер сбрасывается, работа продолжается. Симулятор не должен падать из-за БД.
4. Раз в 60 с в лог пишется число записанных строк по таблицам и `bus.dropped`.
5. Флаг `WRITER_ENABLED` (по умолчанию `true`) в конфиге — для тестов и отладки.

**Готово, когда.** Тест `@db`: публикация 3 tick-сообщений и 2 access-событий → после `flush` строки лежат в БД. С симулятором (после B-04) число строк в `vehicle_positions` растёт примерно на N_vehicles в секунду.

**Проверка.** `uv run pytest tests/storage`; после B-04: `docker compose exec db psql -U logistics -c "SELECT count(*), max(ts) FROM vehicle_positions;"` дважды с интервалом 10 с.

---

## День 2

### A-07 · Авторизация
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-02, B-02 · **День:** 2

**Цель.** JWT-авторизация, три роли, защита REST и WebSocket.

**Файлы.** `backend/app/core/security.py`, `backend/app/api/auth.py`, `backend/app/schemas/auth.py`, правки во всех существующих роутерах, `backend/app/seed/seed.py` (пользователи), `backend/tests/api/test_auth.py`.

**Шаги.**
1. `security.py`:
   - `hash_password` / `verify_password` через `pwdlib` (argon2);
   - `create_access_token(user)` через PyJWT, HS256, `sub=user.id`, `role`, `exp = now + JWT_TTL_HOURS`. Здесь именно **реальное** время, а не симуляции: это не доменная логика;
   - `get_current_user` через `HTTPBearer`, который нормально работает с кнопкой Authorize в `/docs`;
   - `require_role(*roles)` — фабрика зависимостей, при несовпадении роли отдаёт 403.
2. `POST /api/auth/login`: JSON `{login, password}` → `{access_token, token_type: "bearer", user: {id, login, role, full_name}}`. При ошибке 401 с текстом «Неверный логин или пароль». `GET /api/auth/me`.
3. WebSocket: токен из query `?token=`. Если он невалиден — `await ws.close(code=4401)` до `accept`.
4. Seed: функция `seed_users()` создаёт `admin` / `dispatcher` / `security` с паролями из `.env`, если их ещё нет. Вызывается из `seed.py`.
5. Защита роутов (матрица из PLAN.md §3.8):
   - `/scene`, `/history`, `/analytics` — любая роль;
   - CRUD — чтение у всех, запись только у `admin`;
   - `/demo/*` — только `admin`.

**Готово, когда.** Тесты покрывают: успешный логин, неверный пароль → 401, без токена → 401, `security` на CRUD-запись → 403, WebSocket без токена закрывается с 4401.

**Проверка.** `uv run pytest tests/api/test_auth.py -q`; ручная проверка в `/docs` через Authorize.

---

### A-08 · CRUD справочников и `config_changed`
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-07 · **День:** 2

**Цель.** Справочники редактируются через API, а сцена и симулятор сразу видят изменения.

**Файлы.** `backend/app/api/crud.py` (фабрика), `backend/app/api/{buildings,rooms,zones,vehicles,employees,access_groups,sensors,users}.py`, `backend/app/schemas/reference.py`, `backend/app/services/geometry_validation.py`, `backend/tests/api/test_crud.py`.

**Шаги.**
1. Фабрика `make_crud_router(model, read_schema, create_schema, update_schema, entity_name, write_roles=(admin,))` → `GET /`, `GET /{id}`, `POST /`, `PATCH /{id}`, `DELETE /{id}`. Пагинация не нужна, записей мало.
2. Схемы `XxxCreate`, `XxxUpdate` (все поля Optional), `XxxRead`. У `users` пароль только в Create/Update и никогда в Read; хеширование в сервисе.
3. Валидация геометрии через Shapely:
   - полигон из ≥ 3 точек и `is_valid`;
   - комната лежит внутри контура здания (допуск 0.5 м);
   - датчик с `room_id` находится внутри этой комнаты;
   - точки внутри территории `site`.
   - Ошибки отдаются как 422 с русским текстом.
4. Удаление сущности, на которую есть ссылки (FK violation), → 409 «Объект используется: ...».
5. После успешной записи — `bus.publish(CONFIG_CHANGED, ConfigChangedMessage(entity=entity_name))`.

**Готово, когда.** Тесты: CRUD-цикл для зданий и датчиков, 422 на невалидный полигон, 409 на удаление используемого, публикация `config_changed` (проверка через подписку на шину в тесте).

**Проверка.** `uv run pytest tests/api/test_crud.py -q`

---

### A-09 · API истории
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-03, A-06, F-05 · **День:** 2

**Цель.** Отдать фронтенду кусок истории в формате, который проигрывается **тем же кодом**, что и живой поток.

**Файлы.** `backend/app/api/history.py`, `backend/app/services/history.py`, `backend/app/schemas/history.py`, `backend/tests/api/test_history.py`.

**Шаги.**
1. `GET /api/history/frames?from=<ms>&to=<ms>&step=1000` (максимум 15 минут, иначе 422) → `HistoryChunk`:
   ```jsonc
   {
     "from": ..., "to": ..., "step": 1000,
     "initial": {                          // состояние на момент from
       "sensors": [SensorState],          // ВСЕ датчики: последнее значение до from (окно поиска 1 ч)
       "presence": { "<room_id>": [ids], "outdoor": [ids] },
       "incidents": [IncidentDTO]         // открытые на момент from
     },
     "frames": [TickMessage],             // как живой tick: vehicles все, sensors только изменившиеся
     "events": [AccessMessage | CheckpointMessage | IncidentMessage]   // по возрастанию ts
   }
   ```
2. Транспорт: `time_bucket(step, ts)` + `last(x, ts)`, `last(y, ts)` и т. д. с `GROUP BY bucket, vehicle_id`.
3. Датчики: `initial` через `DISTINCT ON (sensor_id) ... WHERE ts < from AND ts >= from - 1h ORDER BY sensor_id, ts DESC`. Кадры — значения в бакетах; в кадр попадают только изменившиеся.
4. Присутствие на момент `from`: прогнать access-события за последние 24 ч до `from` через `core.presence.next_location`. Ту же функцию использует live-режим, **не дублируй логику**.
5. Инциденты:
   - в `initial` — у которых `started_at < from` и (`resolved_at IS NULL` или `resolved_at >= from`);
   - в `events` — создания, подтверждения и закрытия в интервале как `IncidentMessage` с `action`.
6. `GET /api/history/events?from&to&types=access,checkpoint,incident&limit=500` — для ленты и журнала.

**Готово, когда.** Тест `@db` на синтетических данных проверяет:
- датчик без изменений в интервале есть в `initial` и отсутствует в кадрах;
- бакетирование транспорта;
- присутствие на момент `from`;
- инцидент, открытый до `from`, попадает в `initial`.

Ответ на 15 минут при реальном seed < 1 с.

**Проверка.** `uv run pytest tests/api/test_history.py -q`; ручной `curl` на последние 5 минут при работающем симуляторе.

---

### A-10 · Фронт: API-клиент, логин, защищённые роуты
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-07, C-01 · **День:** 2

**Цель.** Фронтенд работает с авторизацией: логин, токен в запросах и WebSocket, доступ по ролям.

**Файлы.** `frontend/src/api/{generated.ts,client.ts}`, `frontend/src/store/auth.ts`, `frontend/src/pages/Login.tsx`, `frontend/src/app/ProtectedRoute.tsx`, правки роутера из C-01.

**Шаги.**
1. `npm run gen:api` при запущенном бэкенде. Сгенерированный файл коммитится.
2. `client.ts`:
   - `createClient<paths>({ baseUrl: '' })` из `openapi-fetch`;
   - middleware добавляет `Authorization: Bearer`;
   - на 401 вызывает `logout()` и редиректит на `/login`.
3. `store/auth.ts` (Zustand): `token`, `user`, `login(login, password)`, `logout()`, `hasRole(...roles)`. Токен хранится в `localStorage`, любое обращение к нему обёрнуто в `try/catch`.
4. Страница логина: Mantine-форма по центру на тёмном фоне, название системы, поля «Логин» и «Пароль», ошибка с бэкенда.
5. `ProtectedRoute roles={[...]}`: без токена ведёт на `/login`, при неподходящей роли показывает «Недостаточно прав».
6. `api/ws.ts` (из C-05) берёт токен из `useAuthStore.getState().token`. Если C-05 уже сделан — допиши.

**Готово, когда.** Без логина любая страница ведёт на `/login`. После входа под `dispatcher` пункт «Админка» скрыт, а прямой переход на `/admin` показывает «Недостаточно прав». Перезагрузка страницы сохраняет вход. `npm run build` и `npm run lint` чисты.

**Проверка.** `npm run build && npm run lint`; ручная проверка трёх ролей.

---

### A-11 · Фронт: админка справочников
- [x] Выполнено

**Роль:** A · **Приоритет:** S · **Зависит от:** A-08, A-10 · **День:** 2–3

**Цель.** Администратор редактирует здания, помещения, зоны, транспорт, сотрудников, группы доступа, датчики и пользователей. Изменения видны на 3D-сцене.

**Файлы.** `frontend/src/pages/admin/{AdminLayout,EntityPage}.tsx`, `frontend/src/pages/admin/entities.ts` (конфиги), `frontend/src/components/{EntityTable,EntityForm,PolygonEditor}.tsx`.

**Шаги.**
1. Каркас: слева список разделов (Здания, Помещения, Зоны, Транспорт, Сотрудники, Группы доступа, Датчики, Пользователи), справа таблица и кнопка «Добавить».
2. **Не пиши 8 страниц вручную.** Сделай `entities.ts`: конфиг на сущность (эндпоинт, колонки, поля формы с типами `text | number | select(enum) | ref(entity) | multiref(entity) | polygon | point | time`) и общие `EntityTable` и `EntityForm` в `Drawer`.
3. Подписи enum-значений по-русски хранятся в одном словаре `frontend/src/i18n/enums.ts`. Его используют и другие экраны.
4. `PolygonEditor`: SVG-вид сверху всей территории (контуры зданий серым, текущий полигон цветом). Клик добавляет вершину, есть кнопки «Удалить последнюю» и «Очистить», рядом редактируемый список координат. Для полей типа `point` тот же компонент ставит одну точку. Для помещений вид приближается к контуру здания.
5. Ошибки 422 и 409 показываются у полей или уведомлением. После сохранения — инвалидация запроса TanStack Query.

**Готово, когда.** Новая зона, нарисованная в админке, через несколько секунд появляется на 3D-сцене (через `config_changed`). Невалидный полигон показывает ошибку бэкенда.

**Проверка.** Ручная: добавить зону, изменить цвет здания, удалить датчик. `npm run build && npm run lint`.

---

### A-12 · Эндпоинты аналитики
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-09, B-12 · **День:** 2–3

**Цель.** Агрегаты для страницы «Аналитика» и графика в карточке датчика.

**Файлы.** `backend/app/api/analytics.py`, `backend/app/services/analytics.py`, `backend/app/schemas/analytics.py`, `backend/tests/api/test_analytics.py`.

**Шаги.** Все эндпоинты принимают `from`, `to` (ISO) и, где нужно, `bucket` из белого списка `1m | 5m | 15m | 1h`. Агрегация через `time_bucket`.
1. `GET /analytics/summary` — за период: число инцидентов по severity, пробег транспорта (км), средняя заполненность складов, потреблённая энергия (кВт·ч), пиковое число людей на территории.
2. `GET /analytics/vehicles` — по каждой единице: секунды в `moving` / `idle` / `loading`, пробег (сумма `speed/3.6 × step`), утилизация %.
3. `GET /analytics/storage` — временной ряд заполненности по складам (среднее по датчикам `storage_fill` здания).
4. `GET /analytics/occupancy` — число людей по зданиям во времени. Считается в Python: прогон access-событий через `core.presence` с выборкой по бакетам. Это тысячи событий в сутки, справится.
5. `GET /analytics/energy` — средняя мощность по зданиям в бакете и кВт·ч.
6. `GET /analytics/incidents` — по типам, по severity, по часам суток, среднее время до подтверждения (`acknowledged_at - started_at`) и до закрытия.
7. `GET /analytics/sensor/{id}` — ряд `avg / min / max` по бакетам.

**Готово, когда.** Тесты `@db` на синтетике для `vehicles`, `storage`, `incidents`. На реальных данных за 1 ч каждый эндпоинт отвечает < 500 мс.

**Проверка.** `uv run pytest tests/api/test_analytics.py -q`

---

## День 3

### A-13 · Фронт: страница «Аналитика»
- [x] Выполнено

**Роль:** A · **Приоритет:** M · **Зависит от:** A-12, A-10 · **День:** 3

**Цель.** Красивая страница с графиками, которая хорошо смотрится на большом экране.

**Файлы.** `frontend/src/pages/Analytics.tsx`, `frontend/src/charts/{theme.ts,*.tsx}`.

**Шаги.**
1. Тема ECharts: тёмная, прозрачный фон, палитра в цветах темы Mantine. Регистрируется один раз через `echarts.registerTheme`.
2. Сверху выбор периода в часах симуляции («1 час», «8 часов», «24 часа») и плитки сводки (`/summary`) с анимированными числами.
3. Графики:
   - заполненность складов — линии;
   - утилизация транспорта — stacked bar по статусам;
   - люди по зданиям — stacked area;
   - энергия по зданиям — stacked bar;
   - инциденты по типам — горизонтальный bar;
   - инциденты по часам суток — heatmap или bar.
4. Подписи и типы на русском через `i18n/enums.ts`. Пустые состояния и скелетоны загрузки.
5. Автообновление раз в 30 с (`refetchInterval`).

**Готово, когда.** Страница работает на данных за последний час, без ошибок в консоли, читается с 3 метров.

**Проверка.** Ручная + `npm run build && npm run lint`.

---

### A-14 · Экспорт отчётов в Excel
- [ ] Выполнено

**Роль:** A · **Приоритет:** C · **Зависит от:** A-12 · **День:** 3

**Цель.** Выгрузить инциденты и утилизацию транспорта за период.

**Шаги.** Зависимость `openpyxl`. Эндпоинты `GET /api/reports/incidents.xlsx?from&to` и `GET /api/reports/vehicles.xlsx?from&to` с заголовками на русском, автошириной колонок, закреплённой шапкой и форматом дат. Кнопки «Экспорт в Excel» на страницах «Инциденты» и «Аналитика».

**Готово, когда.** Файл открывается в Excel или LibreOffice, кириллица отображается корректно.

---

### A-15 · Уведомления о критических инцидентах в Telegram
- [x] Выполнено

**Роль:** A · **Приоритет:** C · **Зависит от:** B-12 · **День:** 3

**Цель.** Сообщать в Telegram о каждом критическом инциденте и давать принять или закрыть его прямо из чата.

**Файлы.** `backend/app/notify/{telegram_api,format,telegram}.py`, `TELEGRAM_*` в `config.py`, `.env.example`, `docker-compose.yml`, lifespan в `main.py`, `backend/scripts/telegram_check.py`, `backend/tests/notify/`.

**Шаги.**
1. `TelegramApi`: Bot API поверх `httpx` (`sendMessage`, `editMessageText`, `getUpdates`, `answerCallbackQuery`, `getMe`), на 429 — пауза `retry_after` и один повтор.
2. `run_outgoing` читает `incident` из шины. Сообщение уходит, если инцидент `created` как critical или поднялся до critical. Каждый инцидент отправляется один раз. При смене статуса сообщение редактируется.
3. `run_polling` (long polling): кнопки «Принять» / «Закрыть» вызывают `IncidentManager.change_status`. `/id` и `/start` отвечают chat_id чата.
4. Бот выключен, пока пусты `TELEGRAM_BOT_TOKEN` или `TELEGRAM_CHAT_IDS`. Ошибки сети только пишутся в лог.

**Готово, когда.** Сценарий `fire_warehouse` присылает сообщение в Telegram. «Принять» в Telegram меняет статус в диспетчерской, «Закрыть» в диспетчерской убирает кнопки в Telegram.

**Проверка.** `uv run pytest tests/notify`; `uv run python -m scripts.telegram_check --send`; сценарии `fire_warehouse` и `cold_storage_failure` (эскалация warning → critical) с реальным ботом.

**Не делать.** Настройки в БД и UI, webhook, привязку чатов к пользователям системы.

---

## Заметки

_Сюда агент записывает найденные проблемы вне рамок текущей задачи._

- **WS 4401 после `accept` (A-07).** `/ws/live` с невалидным токеном сначала принимает соединение, потом закрывает с кодом 4401. Если закрыть до `accept`, uvicorn отвечает на рукопожатие HTTP 403, и браузер видит только сетевую ошибку без кода. A-10: на `close.code === 4401` вызывать `logout()`, а не переподключаться.
- **JWT_SECRET.** PyJWT предупреждает о ключах короче 32 байт. Дефолт в `config.py` и `.env.example` удлинён; в локальном `.env` значение нужно обновить вручную.
- **`/history/events?room_id=` (A-09).** Добавлен необязательный фильтр по помещению для журнала доступа (сценарий демо: «клик по серверной → журнал доступа»). С `room_id` возвращаются только access-события.
- **Замер A-09** (`scripts/fake_history.py`, 20 машин × 1 Гц): `/history/frames` за 15 мин — 0.25–0.33 с и 2.2 МБ при `step=1000`, 0.1 с и 0.65 МБ при `step=5000`.
- **Аналитика (A-12).** `from` / `to` обязательны (ISO с часовым поясом): фронт берёт время симуляции из WS. Показания датчиков хранятся только при изменении, поэтому пустые бакеты заполняются последним известным значением (LOCF). Зависимость от B-12 не понадобилась: аналитика читает таблицу `incidents` напрямую. Замер на `fake_history` за 1 ч: все эндпоинты < 200 мс.
- **A-10.** `/analytics` открыт `admin` и `dispatcher`, `/admin` — только `admin` (`app/roles.ts`); бэкенд пускает в аналитику любую роль. WS подключается только при наличии токена; закрытие с 4401 вызывает `logout()`. `GET /api/incidents` (B-12) пока вызывается обычным `fetch` с заголовком из `authHeaders()`: эндпоинта ещё нет в OpenAPI. Проверено headless Chrome (CDP): редирект на `/login` и обратно, ошибка входа, «Недостаточно прав», 3D-сцена с реального бэкенда.
- **A-13.** Люди и энергия на графиках сгруппированы по типам зданий: зданий 10, а категориальных цветов 8 (палитра проверена валидатором на поверхности `#242424`), цвет закреплён за типом. Заполненность — только склады (`warehouse`). Окно считается от времени симуляции из WS (`useLiveStore.clock`), сдвигается раз в 30 с. Проверено headless Chrome на `fake_history`.
- **A-15 (Telegram).** Кнопки работают только в чатах из `TELEGRAM_CHAT_IDS`, роли `require_role` к ним не применяются: эти чаты считаются доверенными целиком. Id сообщений хранятся в памяти, поэтому после рестарта старые сообщения не редактируются, а открытые до рестарта инциденты повторно не отправляются. Если два бэкенда (uvicorn и docker) работают с одним токеном, `getUpdates` отвечает 409 — в лог идёт предупреждение.
- **A-11.** Админка на конфигах (`pages/admin/entities.ts`): общие `EntityTable` и `EntityForm` в Drawer, преобразования значений — `pages/admin/formValues.ts` (покрыты тестами). Запросы — `request()` из `api/client.ts`: эндпоинт выбирается во время выполнения, типов openapi-fetch тут нет. При редактировании отправляются только изменённые поля. `config_changed` инвалидирует и сцену, и списки админки. Проверено headless Chrome: редактирование здания, создание зоны кликами по карте, 422 на самопересекающийся полигон.
