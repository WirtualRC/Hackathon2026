import { brand } from '../content/brand';
import styles from './Logo.module.css';
import { markShapes } from './logoGeometry';

const full = markShapes(1);

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <polygon points={full.top} fill="var(--marking)" />
      <polygon points={full.left} fill="var(--cobalt)" />
      <polygon points={full.right} fill="var(--ink)" />
      <circle cx={full.dot[0]} cy={full.dot[1]} r={2.6} fill="var(--ink)" />
    </svg>
  );
}

/** Mark + wordmark; `onDark` flips the wordmark for the footer. */
export function Logo({ onDark = false, hidden = false }: { onDark?: boolean; hidden?: boolean }) {
  return (
    <span
      className={styles.logo}
      data-on-dark={onDark || undefined}
      style={hidden ? { visibility: 'hidden' } : undefined}
      data-logo-target
    >
      <LogoMark />
      <span className={styles.word}>{brand.name}</span>
    </span>
  );
}
