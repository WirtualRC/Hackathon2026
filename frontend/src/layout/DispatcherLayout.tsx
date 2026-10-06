import type { ReactNode } from 'react';
import { useDataSource } from '../store/source';
import { useUiStore } from '../store/ui';
import classes from './dispatcher.module.css';
import { Panel } from './Panel';

interface DispatcherLayoutProps {
  /** Full-screen 3D canvas. */
  scene: ReactNode;
  top: ReactNode;
  left: ReactNode;
  right: ReactNode;
  bottom: ReactNode;
  /** Overlays inside the free central area (floor switcher, object card, ...). */
  center?: ReactNode;
}

/** Full-screen control room: 3D canvas with floating panels on top. */
export function DispatcherLayout({
  scene,
  top,
  left,
  right,
  bottom,
  center,
}: DispatcherLayoutProps) {
  const leftCollapsed = useUiStore((s) => s.leftCollapsed);
  const rightCollapsed = useUiStore((s) => s.rightCollapsed);
  const toggleLeft = useUiStore((s) => s.toggleLeft);
  const toggleRight = useUiStore((s) => s.toggleRight);
  const replay = useDataSource((s) => s.source.mode === 'replay');

  return (
    <div
      className={classes.root}
      data-left-collapsed={leftCollapsed || undefined}
      data-right-collapsed={rightCollapsed || undefined}
      data-replay={replay || undefined}
    >
      <div className={classes.canvas}>{scene}</div>
      <div className={classes.overlay}>
        <Panel bare className={classes.top}>
          {top}
        </Panel>
        <Panel
          title="Показатели"
          side="left"
          collapsed={leftCollapsed}
          onToggle={toggleLeft}
          className={classes.left}
        >
          {left}
        </Panel>
        <div className={classes.center}>{center}</div>
        <Panel
          title="Инциденты"
          side="right"
          collapsed={rightCollapsed}
          onToggle={toggleRight}
          className={classes.right}
        >
          {right}
        </Panel>
        <Panel bare className={classes.bottom}>
          {bottom}
        </Panel>
      </div>
    </div>
  );
}
