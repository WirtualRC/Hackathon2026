import { useEffect, useState } from 'react';
import { anchors } from './content/brand';
import type { PlanId } from './content/sections';
import { startSmoothScroll, scrollToTarget } from './lib/smoothScroll';
import { Faq } from './sections/Faq';
import { Footer } from './sections/Footer';
import { HowItWorks } from './sections/HowItWorks';
import { Impact } from './sections/Impact';
import { Nav } from './sections/Nav';
import { Order } from './sections/Order';
import { Preview } from './sections/Preview';
import { Pricing } from './sections/Pricing';
import { Sensors } from './sections/Sensors';
import { World } from './sections/World';

export function App() {
  const [plan, setPlan] = useState<PlanId | null>(null);
  useEffect(() => startSmoothScroll(), []);

  const choosePlan = (p: PlanId) => {
    setPlan(p);
    scrollToTarget(`#${anchors.order}`);
  };

  return (
    <>
      <Nav />
      <main>
        <World />
        <Preview />
        <HowItWorks />
        <Impact />
        <Sensors />
        <Pricing onChoose={choosePlan} />
        <Faq />
        <Order plan={plan} />
      </main>
      <Footer />
    </>
  );
}
