import { useEffect, useState } from 'react';
import './CardShuffle.css';

const STAR = 'M12 2.5 14.9 8.4l6.5.9-4.7 4.6 1.1 6.5L12 17.3l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 2.5Z';

/** Decorative, reusable three-card shuffle. All dimensions scale with --size. */
export default function CardShuffle({
  size = 150,
  activeColor = '#5B3FD6',
  inactiveColor = '#9CA3B0',
  starActive = '#FFA800',
  starInactive = '#D5D9E2',
  bgColor = '#E8E9F0',
  interval = 2200,
  className = '',
}) {
  const [cycle, setCycle] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (reducedMotion) return undefined;
    let timer;
    const start = () => {
      window.clearInterval(timer);
      if (!document.hidden) timer = window.setInterval(() => setCycle((n) => n + 1), interval);
    };
    document.addEventListener('visibilitychange', start);
    start();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', start);
    };
  }, [interval, reducedMotion]);

  const style = {
    '--size': `${size}px`,
    '--card-active-color': activeColor,
    '--card-inactive-color': inactiveColor,
    '--star-active': starActive,
    '--star-inactive': starInactive,
    '--bg-circle': bgColor,
  };

  return (
    <div className={`cardShuffle ${className}`.trim()} style={style} aria-hidden="true">
      {[0, 1, 2].map((card) => {
        const slot = (card + (cycle % 3) * 2) % 3;
        const position = ['left', 'center', 'right'][slot];
        return (
          <div className={`shuffleCard slot-${position}`} key={card}>
            <div className="cardFace cardFaceInactive" />
            <div className="cardFace cardFaceActive" />
            <div className="cardBadge">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={STAR} /></svg>
            </div>
            <div className="cardLabel"><i /><i /></div>
          </div>
        );
      })}
    </div>
  );
}
