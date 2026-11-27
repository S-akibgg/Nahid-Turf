import { useState } from 'react';
import { HERO_SLIDES, SLIDE_SECONDS } from './heroSlides.js';
import './heroShuffle.css';

// If a picture cannot load, show the pitch drawing so the frame is never empty.
const broken = (e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/turf-placeholder.svg'; };

// Shuffles the pictures in a loop. The loading bar under the frame decides the timing:
// when it finishes filling, the next picture appears. Hover over the frame to pause.
export default function HeroShuffle() {
  const [i, setI] = useState(0);
  return (
    <div className="artBox">
      <div className="artFrame">
        {HERO_SLIDES.map((src, k) => (
          <img key={src} src={src} alt={k === i ? 'Football pictures' : ''} className={k === i ? 'on' : ''} onError={broken} />
        ))}
      </div>
      <div className="shuffleBar" role="progressbar" aria-label="Time until the next picture">
        <span key={i} style={{ animationDuration: SLIDE_SECONDS + 's' }} onAnimationEnd={() => setI((i + 1) % HERO_SLIDES.length)} />
      </div>
    </div>
  );
}
