import { AppShell, Group, Text } from '@mantine/core';
import { Outlet } from 'react-router';
import { NavMenu } from './NavMenu';

/** Regular (non-3D) pages: header with navigation and scrollable content. */
export function AppLayout() {
  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Text fw={700}>Диспетчерская</Text>
          <NavMenu />
        </Group>
      </AppShell.Header>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
