import { useEffect } from 'react';
import { startSmoothScroll } from './lib/smoothScroll';
import { Footer } from './sections/Footer';
import { Nav } from './sections/Nav';
import { World } from './sections/World';

export function App() {
  useEffect(() => startSmoothScroll(), []);
  return (
    <>
      <Nav />
      <main>
        <World />
      </main>
      <Footer />
    </>
  );
}
