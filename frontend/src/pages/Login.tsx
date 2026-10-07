import {
  Alert,
  Button,
  Center,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconAlertCircle, IconBuildingFactory2 } from '@tabler/icons-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { login } from '../api/auth';
import { ApiError } from '../api/client';
import type { LoginRedirectState } from '../app/ProtectedRoute';
import { useAuthStore } from '../store/auth';

export function LoginPage() {
  const token = useAuthStore((s) => s.token);
  const navigate = useNavigate();
  const location = useLocation();
  const target = (location.state as LoginRedirectState | null)?.from ?? '/';

  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (token) return <Navigate to={target} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(loginName.trim(), password);
      navigate(target, { replace: true });
    } catch (err) {
      const reachable = err instanceof ApiError && err.status < 500;
      setError(reachable ? err.message : 'Сервер недоступен, попробуйте ещё раз');
    } finally {
      setPending(false);
    }
  };

  return (
    <Center
      h="100vh"
      style={{
        background:
          'radial-gradient(ellipse at top, var(--mantine-color-dark-6), var(--mantine-color-dark-9) 70%)',
      }}
    >
      <Paper p="xl" w={380} radius="md" withBorder shadow="xl">
        <form onSubmit={(e) => void submit(e)}>
          <Stack gap="md">
            <Stack gap={4} align="center" mb="xs">
              <IconBuildingFactory2 size={40} color="var(--mantine-color-cyan-4)" />
              <Title order={2}>Диспетчерская</Title>
              <Text size="sm" c="dimmed" ta="center">
                Мониторинг логистической инфраструктуры предприятия
              </Text>
            </Stack>
            {error && (
              <Alert color="red" variant="light" icon={<IconAlertCircle size={18} />}>
                {error}
              </Alert>
            )}
            <TextInput
              label="Логин"
              value={loginName}
              onChange={(e) => setLoginName(e.currentTarget.value)}
              autoComplete="username"
              autoFocus
              required
            />
            <PasswordInput
              label="Пароль"
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              autoComplete="current-password"
              required
            />
            <Button type="submit" loading={pending} fullWidth mt="xs">
              Войти
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
