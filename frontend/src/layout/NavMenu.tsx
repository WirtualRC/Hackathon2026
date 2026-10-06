import { Button, Group } from '@mantine/core';
import {
  IconAlertTriangle,
  IconChartBar,
  IconMap2,
  IconSettings,
  type Icon,
} from '@tabler/icons-react';
import { Link, useLocation } from 'react-router';

interface NavItem {
  to: string;
  label: string;
  icon: Icon;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Карта', icon: IconMap2 },
  { to: '/incidents', label: 'Инциденты', icon: IconAlertTriangle },
  { to: '/analytics', label: 'Аналитика', icon: IconChartBar },
  { to: '/admin', label: 'Админка', icon: IconSettings },
];

function isActive(to: string, pathname: string): boolean {
  return to === '/' ? pathname === '/' : pathname.startsWith(to);
}

export function NavMenu() {
  const { pathname } = useLocation();
  return (
    <Group gap={4} wrap="nowrap">
      {NAV_ITEMS.map(({ to, label, icon: ItemIcon }) => (
        <Button
          key={to}
          component={Link}
          to={to}
          size="xs"
          variant={isActive(to, pathname) ? 'light' : 'subtle'}
          color={isActive(to, pathname) ? undefined : 'gray'}
          leftSection={<ItemIcon size={16} />}
        >
          {label}
        </Button>
      ))}
    </Group>
  );
}
