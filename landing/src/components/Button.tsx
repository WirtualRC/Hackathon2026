import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react';
import { scrollToTarget } from '../lib/smoothScroll';
import styles from './Button.module.css';

type Variant = 'primary' | 'secondary' | 'ink';

interface CommonProps {
  variant?: Variant;
  size?: 'md' | 'lg';
  children: ReactNode;
}

/** Anchor that scrolls smoothly to an in-page target. */
export function ButtonLink({
  variant = 'primary',
  size = 'md',
  href,
  onClick,
  children,
  ...rest
}: CommonProps & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      {...rest}
      href={href}
      className={styles.button}
      data-variant={variant}
      data-size={size}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && href?.startsWith('#')) {
          e.preventDefault();
          scrollToTarget(href);
        }
      }}
    >
      {children}
    </a>
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  children,
  type = 'button',
  ...rest
}: CommonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} type={type} className={styles.button} data-variant={variant} data-size={size}>
      {children}
    </button>
  );
}
