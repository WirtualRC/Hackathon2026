import { Button, Center, Code, Stack, Text, Title } from '@mantine/core';
import { isRouteErrorResponse, useRouteError } from 'react-router';

/** Fallback for render errors in any route: readable message and a reload button. */
export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : String(error);
  return (
    <Center h="100vh" bg="dark.9">
      <Stack align="center" maw={560} p="md">
        <Title order={3}>Что-то пошло не так</Title>
        <Text c="dimmed" ta="center">
          Интерфейс столкнулся с ошибкой. Данные на сервере не затронуты.
        </Text>
        <Code block w="100%">
          {message}
        </Code>
        <Button onClick={() => location.reload()}>Перезагрузить страницу</Button>
      </Stack>
    </Center>
  );
}
