import { Group, Text } from '@mantine/core';
import type { Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import classes from './kpi.module.css';

interface KpiTileProps {
  title: string;
  icon: Icon;
  /** Big headline value. */
  value?: ReactNode;
  unit?: string;
  children?: ReactNode;
}

export function KpiTile({ title, icon: TileIcon, value, unit, children }: KpiTileProps) {
  return (
    <div className={classes.tile}>
      <Group gap={6} wrap="nowrap" mb={4}>
        <TileIcon size={14} className={classes.icon} />
        <Text className={classes.title}>{title}</Text>
      </Group>
      {value !== undefined && (
        <div className={classes.value}>
          {value}
          {unit && <span className={classes.unit}>{unit}</span>}
        </div>
      )}
      {children}
    </div>
  );
}
