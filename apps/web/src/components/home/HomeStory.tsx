import { ClosingBand } from './ClosingBand';
import { Features } from './Features';
import { Hero } from './Hero';
import { HowItWorks } from './HowItWorks';
import { Tips } from './Tips';
import { WhatItIs } from './WhatItIs';
import './home.css';

/**
 * The public homepage story (T1201): a Santurce restaurant getting ready for service. Server-rendered, works without
 * JavaScript; the only motion is the decorative drift in home.css, which is off unless the browser supports
 * scroll-driven animations, the visitor has not asked for reduced motion, and the screen is at least 1024 px wide.
 */
export function HomeStory() {
  return (
    <>
      <Hero />
      <WhatItIs />
      <HowItWorks />
      <Features />
      <Tips />
      <ClosingBand />
    </>
  );
}
