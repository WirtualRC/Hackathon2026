import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import type { UserRole } from '../api/wsTypes';
import { useAuthStore } from '../store/auth';

/** Where the login page sends the user back to. */
export interface LoginRedirectState {
  from?: string;
}

/**
 * Layout route: without a session -> /login (and back afterwards); with a wrong role ->
 * "Недостаточно прав". Only UX: the backend checks roles itself.
 */
export function ProtectedRoute({ roles }: { roles?: UserRole[] }) {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const location = useLocation();

  if (!token || !user) {
    const state: LoginRedirectState = { from: location.pathname + location.search };
    return <Navigate to="/login" replace state={state} />;
  }
  if (roles && !roles.includes(user.role)) return <Forbidden />;
  return <Outlet />;
}

function Forbidden() {
  return (
    <Center mih="60vh">
      <Stack align="center" gap="xs">
        <IconLock size={48} color="var(--mantine-color-dimmed)" />
        <Title order={3}>Недостаточно прав</Title>
        <Text c="dimmed">Этот раздел недоступен для вашей роли.</Text>
        <Button component={Link} to="/" variant="light" mt="sm">
          На карту
        </Button>
      </Stack>
    </Center>
  );
}
