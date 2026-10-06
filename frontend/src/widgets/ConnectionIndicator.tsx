import { Group, Text, Tooltip } from '@mantine/core';
import { type ConnectionStatus, useLiveStore } from '../store/live';

const VIEW: Record<ConnectionStatus, { color: string; label: string }> = {
  open: { color: 'var(--mantine-color-green-5)', label: 'Онлайн' },
  connecting: { color: 'var(--mantine-color-yellow-5)', label: 'Подключение…' },
  closed: { color: 'var(--mantine-color-red-5)', label: 'Нет связи' },
};

/** WebSocket status dot for the top bar. */
export function ConnectionIndicator() {
  const status = useLiveStore((s) => s.connection);
  const { color, label } = VIEW[status];
  return (
    <Tooltip label="Соединение с сервером">
      <Group gap={6} wrap="nowrap" data-connection={status}>
        <span
          style={{ width: 8, height: 8, borderRadius: '50%', background: color, flex: 'none' }}
        />
        <Text size="xs" c="dimmed">
          {label}
        </Text>
      </Group>
    </Tooltip>
  );
}
