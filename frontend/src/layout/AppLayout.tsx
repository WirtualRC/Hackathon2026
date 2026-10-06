import { AppShell } from '@mantine/core';
import { Outlet } from 'react-router';
import { TopBar } from '../widgets/TopBar';

/** Regular (non-3D) pages: the same top bar and scrollable content. */
export function AppLayout() {
  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <TopBar />
      </AppShell.Header>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
