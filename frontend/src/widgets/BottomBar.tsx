import type { ReactNode } from 'react';
import classes from './bottomBar.module.css';
import { EventTicker } from './EventTicker';

/** Bottom panel: timeline on top, one-line event ticker below. */
export function BottomBar({ timeline }: { timeline: ReactNode }) {
  return (
    <div className={classes.bar}>
      <div className={classes.timeline}>{timeline}</div>
      <div className={classes.ticker}>
        <EventTicker />
      </div>
    </div>
  );
}
