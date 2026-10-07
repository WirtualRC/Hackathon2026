import {
  Button,
  ColorInput,
  Group,
  MultiSelect,
  NumberInput,
  PasswordInput,
  Popover,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState, type FormEvent } from 'react';
import { useDeleteEntity, useEntityList, useSaveEntity } from '../api/admin';
import { ApiError, fieldErrors } from '../api/client';
import type { Point } from '../api/sceneTypes';
import type { EntityConfig, EntityKey, FieldConfig, Row } from '../pages/admin/entities';
import {
  FormErrors,
  initValues,
  toBody,
  type FormValue,
  type FormValues,
} from '../pages/admin/formValues';
import { useSceneStore } from '../store/scene';
import { PolygonEditor, type MapContext } from './PolygonEditor';

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

/** Select options of a referenced entity (loaded lazily, cached per entity). */
function useRefOptions(entity: EntityKey | null, labelOf: (row: Row) => string) {
  const list = useEntityList(entity ?? 'buildings', entity !== null);
  return (list.data ?? []).map((row) => ({ value: String(row.id), label: labelOf(row) }));
}

function RefField({
  field,
  value,
  onChange,
  error,
  labelOf,
}: {
  field: FieldConfig & ({ kind: 'ref' } | { kind: 'multiref' });
  value: FormValue;
  onChange: (v: FormValue) => void;
  error?: string;
  labelOf: (entity: EntityKey) => (row: Row) => string;
}) {
  const data = useRefOptions(field.entity, labelOf(field.entity));
  if (field.kind === 'multiref') {
    return (
      <MultiSelect
        label={field.label}
        data={data}
        value={value as string[]}
        onChange={onChange}
        error={error}
        searchable
        clearable
        description={field.description}
      />
    );
  }
  return (
    <Select
      label={field.label}
      data={data}
      value={value as string | null}
      onChange={onChange}
      error={error}
      searchable
      clearable={field.nullable}
      required={field.required}
      description={field.description}
      placeholder={field.nullable ? 'не задано' : undefined}
    />
  );
}

/** Context for the map editor: what the edited shape sits in. */
function useMapContext(config: EntityConfig, values: FormValues): MapContext {
  const site = useSceneStore((s) => s.site);
  const buildings = useSceneStore((s) => s.buildings);
  const buildingsById = useSceneStore((s) => s.buildingsById);
  const roomsById = useSceneStore((s) => s.roomsById);
  const footprints = buildings.map((b) => b.footprint as Point[]);
  const building =
    typeof values.building_id === 'string'
      ? buildingsById.get(Number(values.building_id))
      : undefined;

  if (config.key === 'rooms' && building) {
    const floor = Number(values.floor) || 1;
    const outlines = building.rooms
      .filter((r) => r.floor === floor)
      .map((r) => r.polygon as Point[]);
    return {
      site,
      outlines,
      highlight: building.footprint as Point[],
      focus: building.footprint as Point[],
    };
  }
  if (config.key === 'sensors') {
    const room =
      typeof values.room_id === 'string' ? roomsById.get(Number(values.room_id)) : undefined;
    const roomBuilding = room ? buildingsById.get(room.building_id) : building;
    return {
      site,
      outlines: roomBuilding ? roomBuilding.rooms.map((r) => r.polygon as Point[]) : footprints,
      highlight: (room?.polygon ?? roomBuilding?.footprint ?? null) as Point[] | null,
      focus: (roomBuilding?.footprint ?? null) as Point[] | null,
    };
  }
  return { site, outlines: footprints };
}

interface EntityFormProps {
  config: EntityConfig;
  row?: Row;
  labelOf: (entity: EntityKey) => (row: Row) => string;
  onDone: () => void;
}

/** Create / edit form of one entity, shown in a Drawer. Backend 422s land on fields. */
export function EntityForm({ config, row, labelOf, onDone }: EntityFormProps) {
  const [values, setValues] = useState<FormValues>(() => initValues(config, row));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSaveEntity(config.key);
  const remove = useDeleteEntity(config.key);
  const mapContext = useMapContext(config, values);

  const set = (name: string) => (v: FormValue) => {
    setValues((prev) => ({ ...prev, [name]: v }));
    setErrors((prev) => {
      const { [name]: _, ...rest } = prev;
      return rest;
    });
  };

  const fail = (err: unknown) => {
    if (err instanceof FormErrors) {
      setErrors(err.fields);
      return;
    }
    if (err instanceof ApiError && err.status === 422) {
      const byField = fieldErrors(err.body);
      if (Object.keys(byField).length) {
        setErrors(byField);
        return;
      }
    }
    notifications.show({ color: 'red', title: 'Не сохранено', message: (err as Error).message });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const body = toBody(config, values, row);
      if (row && Object.keys(body).length === 0) {
        onDone();
        return;
      }
      await save.mutateAsync({ id: row?.id, body });
      notifications.show({
        color: 'teal',
        message: row ? 'Изменения сохранены' : 'Запись добавлена',
      });
      onDone();
    } catch (err) {
      fail(err);
    }
  };

  const del = async () => {
    if (!row) return;
    try {
      await remove.mutateAsync(row.id);
      notifications.show({ color: 'teal', message: 'Запись удалена' });
      onDone();
    } catch (err) {
      fail(err);
    }
  };

  const render = (f: FieldConfig) => {
    const value = values[f.name];
    const error = f.kind === 'point' ? (errors[f.x] ?? errors[f.y]) : errors[f.name];
    const common = { label: f.label, error, description: f.description, required: f.required };
    switch (f.kind) {
      case 'text':
        return (
          <TextInput
            {...common}
            value={value as string}
            onChange={(e) => set(f.name)(e.currentTarget.value)}
          />
        );
      case 'password':
        return (
          <PasswordInput
            {...common}
            required={!row && f.createOnly}
            value={value as string}
            onChange={(e) => set(f.name)(e.currentTarget.value)}
            autoComplete="new-password"
          />
        );
      case 'time':
        return (
          <TextInput
            {...common}
            type="time"
            value={value as string}
            onChange={(e) => set(f.name)(e.currentTarget.value)}
          />
        );
      case 'color':
        return (
          <ColorInput {...common} value={value as string} onChange={set(f.name)} format="hex" />
        );
      case 'number':
        return (
          <NumberInput
            {...common}
            value={value as number | string}
            onChange={(v) => set(f.name)(v === '' ? '' : Number(v))}
            min={f.min}
            max={f.max}
            step={f.step}
            decimalScale={f.step && f.step < 1 ? 2 : undefined}
            placeholder={f.nullable ? 'не задано' : undefined}
          />
        );
      case 'select':
        return (
          <Select
            {...common}
            data={options(f.options)}
            value={value as string | null}
            onChange={set(f.name)}
            allowDeselect={false}
          />
        );
      case 'multiselect':
        return (
          <MultiSelect
            {...common}
            data={options(f.options)}
            value={value as string[]}
            onChange={set(f.name)}
            clearable
          />
        );
      case 'ref':
      case 'multiref':
        return (
          <RefField
            field={f}
            value={value}
            onChange={set(f.name)}
            error={error}
            labelOf={labelOf}
          />
        );
      case 'bool':
        return (
          <Switch
            label={f.label}
            checked={Boolean(value)}
            onChange={(e) => set(f.name)(e.currentTarget.checked)}
          />
        );
      case 'json':
        return (
          <Textarea
            {...common}
            value={value as string}
            onChange={(e) => set(f.name)(e.currentTarget.value)}
            autosize
            minRows={3}
            styles={{ input: { fontFamily: 'monospace' } }}
          />
        );
      case 'polygon':
      case 'point':
        return (
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {f.label}
              {f.required && (
                <Text span c="red">
                  {' '}
                  *
                </Text>
              )}
            </Text>
            <PolygonEditor
              mode={f.kind}
              value={value as Point[]}
              onChange={set(f.name)}
              context={mapContext}
              error={error}
            />
          </Stack>
        );
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack gap="sm">
        {config.fields.map((f) => (
          <div key={f.name}>{render(f)}</div>
        ))}
        <Group justify="space-between" mt="md">
          {row ? (
            <Popover position="top-start" withArrow>
              <Popover.Target>
                <Button variant="subtle" color="red">
                  Удалить
                </Button>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap="xs">
                  <Text size="sm">Удалить «{config.label(row)}»?</Text>
                  <Button
                    color="red"
                    size="xs"
                    loading={remove.isPending}
                    onClick={() => void del()}
                  >
                    Да, удалить
                  </Button>
                </Stack>
              </Popover.Dropdown>
            </Popover>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" onClick={onDone}>
              Отмена
            </Button>
            <Button type="submit" loading={save.isPending}>
              {row ? 'Сохранить' : 'Добавить'}
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
}
