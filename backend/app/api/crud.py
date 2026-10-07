"""Generic CRUD router for reference data. Every write publishes `config_changed`."""

import re
from collections.abc import Awaitable, Callable, Sequence
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import SessionDep
from app.core.bus import CONFIG_CHANGED, get_bus
from app.core.security import get_current_user, require_role
from app.db.base import Base
from app.models.enums import UserRole
from app.schemas.ws import ConfigChangedMessage, ConfigEntity
from app.services.geometry_validation import raise_422, validation_error

Validator = Callable[[AsyncSession, dict[str, Any]], Awaitable[None]]
Prepare = Callable[[dict[str, Any]], dict[str, Any]]

TABLE_LABELS = {
    "buildings": "здания",
    "rooms": "помещения",
    "zones": "зоны",
    "vehicles": "транспорт",
    "employees": "сотрудники",
    "access_groups": "группы доступа",
    "sensors": "датчики",
    "users": "пользователи",
    "incidents": "инциденты",
}


def _sqlstate(exc: IntegrityError) -> str | None:
    return getattr(exc.orig, "sqlstate", None) or getattr(exc.orig, "pgcode", None)


def integrity_http_error(exc: IntegrityError, deleting: bool) -> HTTPException:
    # asyncpg keeps "Key (col)=(val) ... table "t"" in `detail`, not in the message.
    message = f"{exc.orig} {getattr(exc.orig, 'detail', '') or ''}"
    match _sqlstate(exc):  # 23503: foreign key violation, 23505: unique violation
        case "23503" if deleting:
            table = re.search(r'from table "(\w+)"', message)
            used_by = TABLE_LABELS.get(table.group(1), table.group(1)) if table else "другие записи"
            return HTTPException(status.HTTP_409_CONFLICT, f"Объект используется: {used_by}")
        case "23503":
            column = re.search(r"Key \((\w+)\)", message)
            field = column.group(1) if column else "id"
            return validation_error([(field, "Связанный объект не найден")])
        case "23505":
            column = re.search(r"Key \((\w+)\)=\((.*?)\)", message)
            what = f"{column.group(1)} = {column.group(2)}" if column else "запись"
            return HTTPException(status.HTTP_409_CONFLICT, f"Уже существует: {what}")
    return HTTPException(status.HTTP_409_CONFLICT, "Конфликт данных")


def make_crud_router(
    *,
    model: type[Base],
    read: type[BaseModel],
    create: type[BaseModel],
    update: type[BaseModel],
    entity: ConfigEntity,
    prefix: str,
    tag: str,
    validate: Validator | None = None,
    prepare: Prepare | None = None,
    write_roles: Sequence[UserRole] = (UserRole.ADMIN,),
) -> APIRouter:
    """GET / , GET /{id}, POST /, PATCH /{id}, DELETE /{id}. Reads: any role."""
    router = APIRouter(prefix=prefix, tags=[tag])
    can_read = [Depends(get_current_user)]
    can_write = [Depends(require_role(*write_roles))]
    columns = {c.key: c for c in model.__table__.columns}  # type: ignore[attr-defined]

    async def get_or_404(session: AsyncSession, item_id: int) -> Any:
        obj = await session.get(model, item_id)
        if obj is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Не найдено")
        return obj

    async def commit(session: AsyncSession, deleting: bool = False) -> None:
        try:
            await session.commit()
        except IntegrityError as exc:
            await session.rollback()
            raise integrity_http_error(exc, deleting) from exc
        get_bus().publish(CONFIG_CHANGED, ConfigChangedMessage(entity=entity))

    def check_not_null(data: dict[str, Any]) -> None:
        raise_422(
            [
                (key, "Поле обязательно")
                for key, value in data.items()
                if value is None and key in columns and not columns[key].nullable
            ]
        )

    @router.get("", dependencies=can_read, response_model=list[read])
    async def list_items(session: SessionDep) -> Any:
        return (await session.scalars(select(model).order_by(model.id))).all()  # type: ignore[attr-defined]

    @router.get("/{item_id}", dependencies=can_read, response_model=read)
    async def get_item(item_id: int, session: SessionDep) -> Any:
        return await get_or_404(session, item_id)

    @router.post(
        "", dependencies=can_write, response_model=read, status_code=status.HTTP_201_CREATED
    )
    async def create_item(body: create, session: SessionDep) -> Any:  # type: ignore[valid-type]
        data = body.model_dump()
        if validate is not None:
            await validate(session, data)
        if prepare is not None:
            data = prepare(data)
        obj = model(**data)
        session.add(obj)
        await commit(session)
        await session.refresh(obj)
        return obj

    @router.patch("/{item_id}", dependencies=can_write, response_model=read)
    async def update_item(item_id: int, body: update, session: SessionDep) -> Any:  # type: ignore[valid-type]
        obj = await get_or_404(session, item_id)
        data = body.model_dump(exclude_unset=True)
        check_not_null(data)
        if validate is not None:
            current = {key: getattr(obj, key) for key in columns}
            await validate(session, current | data)
        if prepare is not None:
            data = prepare(data)
        for key, value in data.items():
            setattr(obj, key, value)
        await commit(session)
        await session.refresh(obj)
        return obj

    @router.delete("/{item_id}", dependencies=can_write, status_code=status.HTTP_204_NO_CONTENT)
    async def delete_item(item_id: int, session: SessionDep) -> Response:
        obj = await get_or_404(session, item_id)
        await session.delete(obj)
        await commit(session, deleting=True)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
