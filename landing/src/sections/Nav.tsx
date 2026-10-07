import { useEffect, useRef } from 'react';
import { ButtonLink } from '../components/Button';
import { Logo } from '../components/Logo';
import { anchors, navLinks } from '../content/brand';
import { ScrollTrigger } from '../lib/gsap';
import { scrollToTarget } from '../lib/smoothScroll';
import styles from './Nav.module.css';

/** Hides while scrolling down, comes back on the first scroll up. */
export function Nav() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const trigger = ScrollTrigger.create({
      start: 0,
      end: 'max',
      onUpdate: (self) => {
        const y = self.scroll();
        el.dataset.solid = String(y > 24);
        el.dataset.hidden = String(self.direction === 1 && y > window.innerHeight * 0.6);
      },
    });
    return () => trigger.kill();
  }, []);

  return (
    <header ref={ref} className={styles.nav} data-solid="false" data-hidden="false">
      <div className={`container ${styles.inner}`}>
        <a
          href="#top"
          className={styles.home}
          aria-label="Наверх"
          onClick={(e) => {
            e.preventDefault();
            scrollToTarget('#top');
          }}
        >
          <Logo />
        </a>
        <nav className={styles.links} aria-label="Разделы">
          {navLinks.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={(e) => {
                e.preventDefault();
                scrollToTarget(l.href);
              }}
            >
              {l.label}
            </a>
          ))}
        </nav>
        <ButtonLink href={`#${anchors.order}`}>Оставить заявку</ButtonLink>
      </div>
    </header>
  );
}
