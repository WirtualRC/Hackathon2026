import { Group, Text } from '@mantine/core';
import { useSceneQuery } from '../api/scene';
import { DispatcherLayout } from '../layout/DispatcherLayout';
import { NavMenu } from '../layout/NavMenu';
import { Scene } from '../scene/Scene';
import { useSceneStore } from '../store/scene';

export function DispatcherPage() {
  useSceneQuery();
  const site = useSceneStore((s) => s.site);
  return (
    <DispatcherLayout
      scene={<Scene width={site.width} height={site.height} />}
      top={
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Text fw={700}>Диспетчерская</Text>
          <NavMenu />
        </Group>
      }
      left={<Text c="dimmed">KPI</Text>}
      right={<Text c="dimmed">Инциденты</Text>}
      bottom={
        <Text c="dimmed" p="md">
          Таймлайн
        </Text>
      }
    />
  );
}
