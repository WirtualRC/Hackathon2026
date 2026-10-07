import { Badge, Center, Loader, ScrollArea, Table, Text } from '@mantine/core';
import { useEntityList } from '../api/admin';
import type { ColumnConfig, EntityConfig, EntityKey, Row } from '../pages/admin/entities';

/** Label of a referenced row; each referenced entity is loaded once and cached. */
function RefCell({
  entity,
  id,
  labelOf,
}: {
  entity: EntityKey;
  id: unknown;
  labelOf: (row: Row) => string;
}) {
  const list = useEntityList(entity);
  if (id === null || id === undefined) return <Text c="dimmed">—</Text>;
  const row = list.data?.find((r) => r.id === id);
  return <>{row ? labelOf(row) : `#${String(id)}`}</>;
}

function Cell({
  column,
  row,
  labelOf,
}: {
  column: ColumnConfig;
  row: Row;
  labelOf: (entity: EntityKey) => (row: Row) => string;
}) {
  const value = row[column.key];
  if (column.ref) return <RefCell entity={column.ref} id={value} labelOf={labelOf(column.ref)} />;
  if (typeof value === 'boolean')
    return (
      <Badge variant="light" color={value ? 'teal' : 'gray'}>
        {value ? 'да' : 'нет'}
      </Badge>
    );
  if (value === null || value === undefined || value === '') return <Text c="dimmed">—</Text>;
  if (column.labels) return <>{column.labels[String(value)] ?? String(value)}</>;
  if (typeof value === 'string' && /^\d\d:\d\d:\d\d$/.test(value)) return <>{value.slice(0, 5)}</>;
  return <>{String(value)}</>;
}

interface EntityTableProps {
  config: EntityConfig;
  filter: string;
  onOpen: (row: Row) => void;
  labelOf: (entity: EntityKey) => (row: Row) => string;
}

export function EntityTable({ config, filter, onOpen, labelOf }: EntityTableProps) {
  const list = useEntityList(config.key);
  if (list.isPending) {
    return (
      <Center h={200}>
        <Loader />
      </Center>
    );
  }
  if (list.isError) {
    return (
      <Center h={200}>
        <Text c="red">Не удалось загрузить: {list.error.message}</Text>
      </Center>
    );
  }
  const needle = filter.trim().toLowerCase();
  const rows = list.data.filter(
    (row) =>
      !needle ||
      config.columns.some((c) =>
        String(row[c.key] ?? '')
          .toLowerCase()
          .includes(needle),
      ),
  );
  return (
    <ScrollArea>
      <Table highlightOnHover striped verticalSpacing="xs" stickyHeader>
        <Table.Thead>
          <Table.Tr>
            {config.columns.map((c) => (
              <Table.Th key={c.key}>{c.label}</Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((row) => (
            <Table.Tr key={row.id} onClick={() => onOpen(row)} style={{ cursor: 'pointer' }}>
              {config.columns.map((c) => (
                <Table.Td key={c.key}>
                  <Cell column={c} row={row} labelOf={labelOf} />
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {rows.length === 0 && (
        <Center h={120}>
          <Text c="dimmed">{needle ? 'Ничего не найдено' : 'Записей пока нет'}</Text>
        </Center>
      )}
    </ScrollArea>
  );
}
