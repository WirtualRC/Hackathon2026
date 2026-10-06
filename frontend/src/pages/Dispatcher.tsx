import { Group, Text } from '@mantine/core';
import { useSceneQuery } from '../api/scene';
import { DispatcherLayout } from '../layout/DispatcherLayout';
import { NavMenu } from '../layout/NavMenu';
import { Scene } from '../scene/Scene';
import { ConnectionIndicator } from '../widgets/ConnectionIndicator';
import { LiveSummary } from '../widgets/LiveSummary';

export function DispatcherPage() {
  useSceneQuery();
  return (
    <DispatcherLayout
      scene={<Scene />}
      top={
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Text fw={700}>Диспетчерская</Text>
          <Group gap="lg" wrap="nowrap">
            <ConnectionIndicator />
            <NavMenu />
          </Group>
        </Group>
      }
      left={<LiveSummary />}
      right={<Text c="dimmed">Инциденты</Text>}
      bottom={
        <Text c="dimmed" p="md">
          Таймлайн
        </Text>
      }
    />
  );
}
