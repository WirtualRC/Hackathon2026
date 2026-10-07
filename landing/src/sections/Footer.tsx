import { Logo } from '../components/Logo';
import { brand, navLinks } from '../content/brand';
import { scrollToTarget } from '../lib/smoothScroll';
import styles from './Footer.module.css';

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.inner}`}>
        <div className={styles.brand}>
          <Logo onDark />
          <p>{brand.tagline}</p>
        </div>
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
        <p className={styles.meta}>
          © {brand.year}, проект хакатона. <a href={`mailto:${brand.email}`}>{brand.email}</a>
        </p>
      </div>
    </footer>
  );
}
