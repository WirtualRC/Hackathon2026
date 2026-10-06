import { Group, Text } from '@mantine/core';
import { IconRotate360 } from '@tabler/icons-react';
import panelClasses from '../layout/dispatcher.module.css';
import { useUiStore } from '../store/ui';

/** Caption at the top of the scene while the camera tour runs. */
export function TourCaption() {
  const touring = useUiStore((s) => s.touring);
  const caption = useUiStore((s) => s.tourCaption);
  if (!touring) return null;
  return (
    <div
      className={panelClasses.panel}
      style={{
        position: 'absolute',
        top: 0,
        left: '50%',
        transform: 'translateX(-50%)',
        padding: '6px 14px',
        pointerEvents: 'none',
      }}
    >
      <Group gap={8} wrap="nowrap">
        <IconRotate360 size={16} color="var(--mantine-color-cyan-4)" />
        <Text size="sm" fw={600}>
          {caption ?? 'Облёт территории'}
        </Text>
        <Text size="xs" c="dimmed">
          любое действие — остановить
        </Text>
      </Group>
    </div>
  );
}
