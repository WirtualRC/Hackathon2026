import { ActionIcon, Tooltip } from '@mantine/core';
import {
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';
import classes from './dispatcher.module.css';

interface PanelProps {
  title?: string;
  /** Side of the screen; enables the collapse button when `onToggle` is given. */
  side?: 'left' | 'right';
  collapsed?: boolean;
  onToggle?: () => void;
  className?: string;
  /** Without a header the body has no padding — the content controls its own layout. */
  bare?: boolean;
  children?: ReactNode;
}

/** Translucent floating panel over the 3D scene. */
export function Panel({
  title,
  side,
  collapsed = false,
  onToggle,
  className,
  bare = false,
  children,
}: PanelProps) {
  const cls = className ? `${classes.panel} ${className}` : classes.panel;

  if (bare) {
    return <div className={cls}>{children}</div>;
  }

  const CollapseIcon =
    side === 'right'
      ? collapsed
        ? IconLayoutSidebarRightExpand
        : IconLayoutSidebarRightCollapse
      : collapsed
        ? IconLayoutSidebarLeftExpand
        : IconLayoutSidebarLeftCollapse;

  return (
    <div className={cls} data-collapsed={collapsed || undefined}>
      <div className={classes.panelHeader}>
        <span className={classes.panelTitle}>{title}</span>
        {onToggle && (
          <Tooltip label={collapsed ? 'Развернуть' : 'Свернуть'} withinPortal>
            <ActionIcon variant="subtle" color="gray" size="sm" onClick={onToggle}>
              <CollapseIcon size={18} />
            </ActionIcon>
          </Tooltip>
        )}
      </div>
      <div className={classes.panelBody}>{children}</div>
    </div>
  );
}
