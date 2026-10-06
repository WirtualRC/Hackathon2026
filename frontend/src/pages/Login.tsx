import { Center, Paper, Text, Title } from '@mantine/core';

// Placeholder: the login form is implemented in A-10.
export function LoginPage() {
  return (
    <Center h="100vh" bg="dark.9">
      <Paper p="xl" w={360} withBorder>
        <Title order={3}>Диспетчерская</Title>
        <Text c="dimmed" mt="sm">
          Вход в систему появится позже
        </Text>
      </Paper>
    </Center>
  );
}
