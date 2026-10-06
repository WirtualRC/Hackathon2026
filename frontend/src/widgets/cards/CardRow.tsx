import { Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';

/** Label / value line in object cards. */
export function CardRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Group justify="space-between" gap="xs" wrap="nowrap">
      <Text size="xs" c="dimmed" style={{ flex: 'none' }}>
        {label}
      </Text>
      <Text size="sm" ta="right" truncate>
        {children}
      </Text>
    </Group>
  );
}
