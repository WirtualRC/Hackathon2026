import { Group, Text } from '@mantine/core';
import { Canvas } from '@react-three/fiber';
import { DispatcherLayout } from '../layout/DispatcherLayout';
import { NavMenu } from '../layout/NavMenu';

// Placeholder scene until C-02 replaces it with scene/Scene.tsx.
function PlaceholderScene() {
  return (
    <Canvas camera={{ position: [300, 300, 300], fov: 45, far: 5000 }}>
      <color attach="background" args={['#0b0e14']} />
      <gridHelper args={[800, 8, '#2c3440', '#1a1f28']} />
    </Canvas>
  );
}

export function DispatcherPage() {
  return (
    <DispatcherLayout
      scene={<PlaceholderScene />}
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
