import {
  Badge,
  Button,
  Drawer,
  Group,
  NavLink,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import {
  IconBuilding,
  IconCar,
  IconDoor,
  IconKey,
  IconPlus,
  IconPolygon,
  IconSearch,
  IconUser,
  IconUsers,
  IconWifi,
  type Icon,
} from '@tabler/icons-react';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { useEntityList } from '../../api/admin';
import { useSceneQuery } from '../../api/scene';
import { EntityForm } from '../../components/EntityForm';
import { EntityTable } from '../../components/EntityTable';
import { ENTITIES, ENTITY_BY_KEY, type EntityConfig, type EntityKey, type Row } from './entities';

const ICONS: Record<EntityKey, Icon> = {
  buildings: IconBuilding,
  rooms: IconDoor,
  zones: IconPolygon,
  vehicles: IconCar,
  employees: IconUsers,
  'access-groups': IconKey,
  sensors: IconWifi,
  users: IconUser,
};

const labelOf = (entity: EntityKey) => ENTITY_BY_KEY.get(entity)!.label;

function SectionLink({ config, active }: { config: EntityConfig; active: boolean }) {
  const count = useEntityList(config.key).data?.length;
  const SectionIcon = ICONS[config.key];
  return (
    <NavLink
      component={Link}
      to={`/admin/${config.key}`}
      label={config.title}
      active={active}
      leftSection={<SectionIcon size={18} />}
      rightSection={
        count !== undefined && (
          <Badge variant="light" color="gray" size="sm">
            {count}
          </Badge>
        )
      }
    />
  );
}

function EntityPage({ config }: { config: EntityConfig }) {
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [filter, setFilter] = useState('');
  const close = () => setEditing(null);
  return (
    <Stack gap="md" style={{ flex: 1, minWidth: 0 }}>
      <Group justify="space-between">
        <Title order={3}>{config.title}</Title>
        <Group gap="sm">
          <TextInput
            placeholder="Поиск"
            leftSection={<IconSearch size={16} />}
            value={filter}
            onChange={(e) => setFilter(e.currentTarget.value)}
            w={240}
          />
          <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')}>
            Добавить
          </Button>
        </Group>
      </Group>
      <Paper withBorder radius="md" p="xs">
        <EntityTable config={config} filter={filter} onOpen={setEditing} labelOf={labelOf} />
      </Paper>
      <Drawer
        opened={editing !== null}
        onClose={close}
        position="right"
        size="lg"
        title={
          <Text fw={600} size="lg">
            {editing === 'new' ? `Добавить ${config.noun}` : `Изменить ${config.noun}`}
          </Text>
        }
      >
        {editing !== null && (
          <EntityForm
            // A fresh form per opened row.
            key={editing === 'new' ? 'new' : editing.id}
            config={config}
            row={editing === 'new' ? undefined : editing}
            labelOf={labelOf}
            onDone={close}
          />
        )}
      </Drawer>
    </Stack>
  );
}

/** Admin section: reference data of every entity, edited through one generic table + form. */
export function AdminLayout() {
  useSceneQuery(); // building outlines for the map editor
  const section = useParams()['*']?.split('/')[0] as EntityKey | undefined;
  const config = section ? ENTITY_BY_KEY.get(section) : undefined;
  if (!config) return <Navigate to="/admin/buildings" replace />;
  return (
    <Group align="flex-start" gap="lg" wrap="nowrap" maw={1800} mx="auto">
      <Paper withBorder radius="md" p="xs" w={240} style={{ flex: 'none' }}>
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" px="sm" py={6}>
          Справочники
        </Text>
        {ENTITIES.map((e) => (
          <SectionLink key={e.key} config={e} active={e.key === config.key} />
        ))}
      </Paper>
      <EntityPage key={config.key} config={config} />
    </Group>
  );
}
