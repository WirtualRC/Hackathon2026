import { ActionIcon, Badge, Group, Menu, Text } from '@mantine/core';
import { IconBuildingFactory2, IconLogin, IconUserCircle } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { NavMenu } from '../layout/NavMenu';
import { useSceneStore } from '../store/scene';
import { getSource, useDataSource } from '../store/source';
import { ConnectionIndicator } from './ConnectionIndicator';
import classes from './topBar.module.css';

const DATE = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'long', weekday: 'short' });
const TIME = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Simulation clock; writes to the DOM 4×/s from the active source (no re-renders). */
function SimClock() {
  const date = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const tick = () => {
      const now = getSource().now();
      if (!now) return;
      const d = new Date(now);
      if (date.current) date.current.textContent = DATE.format(d);
      if (time.current) time.current.textContent = TIME.format(d);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, []);
  return (
    <div className={classes.clock} data-testid="sim-clock">
      <span ref={time} className={classes.time}>
        --:--:--
      </span>
      <span ref={date} className={classes.date} />
    </div>
  );
}

function ModeBadge() {
  const mode = useDataSource((s) => s.source.mode);
  return mode === 'live' ? (
    <Badge
      color="green"
      variant="light"
      className={classes.live}
      leftSection={<span className={classes.dot} />}
    >
      LIVE
    </Badge>
  ) : (
    <Badge color="yellow" variant="filled">
      ИСТОРИЯ
    </Badge>
  );
}

// TODO(A-10): real user name, role and logout from store/auth.
function UserMenu() {
  const navigate = useNavigate();
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon variant="subtle" color="gray" size="lg" aria-label="Пользователь">
          <IconUserCircle size={22} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Вход не выполнен</Menu.Label>
        <Menu.Item leftSection={<IconLogin size={14} />} onClick={() => navigate('/login')}>
          Войти
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

/** Top bar: system name, sim clock, LIVE/history badge, connection, navigation, user. */
export function TopBar() {
  const siteName = useSceneStore((s) => s.site.name);
  return (
    <Group h="100%" px="md" justify="space-between" wrap="nowrap" gap="md">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <IconBuildingFactory2
          size={24}
          color="var(--mantine-color-cyan-4)"
          style={{ flex: 'none' }}
        />
        <div style={{ minWidth: 0 }}>
          <Text fw={700} lh={1.2} truncate>
            Диспетчерская
          </Text>
          {siteName && (
            <Text size="xs" c="dimmed" lh={1.2} truncate>
              {siteName}
            </Text>
          )}
        </div>
      </Group>
      <Group gap="lg" wrap="nowrap">
        <SimClock />
        <ModeBadge />
        <ConnectionIndicator />
        <NavMenu />
        <UserMenu />
      </Group>
    </Group>
  );
}
