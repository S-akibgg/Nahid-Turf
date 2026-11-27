"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { HERO_SLIDES } from '../heroSlides.js';
import styles from './HeroCardShuffle.module.css';

type HeroCardShuffleProps = {
  images?: string[];
  interval?: number;
  title?: string;
  className?: string;
};

type SlotPosition = { name: string; x?: number; side?: -1 | 1; distance?: number; rotate: number; scale: number; opacity: number; zIndex: number; far?: boolean };

const TURF_HERO_IMAGES = [1, 2, 3, 4, 5].map((number) =>
  `/media/turf-hero/hero${number === 1 ? '' : `-${number}`}.jpg`,
);

const positions: SlotPosition[] = [
  { name: 'center', x: 0, rotate: 0, scale: 1, opacity: 1, zIndex: 5 },
  { name: 'right-one', side: 1, distance: 0.28, rotate: 8, scale: 0.9, opacity: 0.85, zIndex: 4 },
  { name: 'right-two', side: 1, distance: 0.48, rotate: 16, scale: 0.8, opacity: 0.6, zIndex: 3, far: true },
  { name: 'left-two', side: -1, distance: 0.48, rotate: -16, scale: 0.8, opacity: 0.6, zIndex: 3, far: true },
  { name: 'left-one', side: -1, distance: 0.28, rotate: -8, scale: 0.9, opacity: 0.85, zIndex: 4 },
];

const spring = { type: 'spring', stiffness: 220, damping: 22 };
const fade = { duration: 0.4, ease: 'easeInOut' };

export default function HeroCardShuffle({ images = TURF_HERO_IMAGES, interval = 3500, title = 'Nahid Turf', className = '' }: HeroCardShuffleProps) {
  const count = images.length;
  const imageKey = images.join('|');
  const [failedImages, setFailedImages] = useState<number[]>([]);
  const reduceMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [heroWidth, setHeroWidth] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [transitIndex, setTransitIndex] = useState(-1);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef(activeIndex);
  const transitTimer = useRef<number | undefined>(undefined);
  activeRef.current = activeIndex;

  useEffect(() => {
    const node = heroRef.current;
    if (!node) return undefined;
    const measure = () => {
      setHeroWidth(node.clientWidth);
      setMobile(node.clientWidth < 1024);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, []);

  // Decode every source before the first transition so a card never appears blank.
  useEffect(() => {
    images.forEach((src) => {
      const image = new Image();
      image.src = src;
      image.decode?.().catch(() => {});
    });
  }, [imageKey]);

  const goTo = useCallback((nextIndex: number) => {
    if (!count) return;
    const next = (nextIndex + count) % count;
    const current = activeRef.current;
    if (next === current) return;
    const direction = (next - current + count) % count;
    // The far card crossing behind the stack is hidden during its reposition.
    const crossing = count === 5 && direction === 1
      ? (current + 3) % count
      : count === 5 && direction === count - 1
        ? (current + 2) % count
        : -1;
    window.clearTimeout(transitTimer.current);
    setTransitIndex(crossing);
    activeRef.current = next;
    setActiveIndex(next);
    if (crossing >= 0) transitTimer.current = window.setTimeout(() => setTransitIndex(-1), 420);
  }, [count]);

  const imageSource = (index: number) => failedImages.includes(index) ? HERO_SLIDES[index] || images[index] : images[index];
  const markImageFailed = (index: number) => setFailedImages((current) => current.includes(index) ? current : [...current, index]);

  useEffect(() => () => window.clearTimeout(transitTimer.current), []);

  useEffect(() => {
    if (reduceMotion !== false || paused || count < 2) return undefined;
    let timer: number | undefined;
    const start = () => {
      window.clearInterval(timer);
      if (!document.hidden) timer = window.setInterval(() => goTo(activeRef.current + 1), interval);
    };
    document.addEventListener('visibilitychange', start);
    start();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', start);
    };
  }, [count, goTo, interval, paused, reduceMotion]);

  if (!count) return null;

  return (
    <div
      ref={heroRef}
      className={`${styles.heroCardShuffle} ${className}`.trim()}
      style={{ position: 'absolute', inset: 0, zIndex: 1, minWidth: 0, overflow: 'hidden', borderRadius: 'inherit', pointerEvents: 'none', perspective: 1200 }}
      role="region"
      aria-roledescription="carousel"
      aria-label={`${title} photos`}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') { event.preventDefault(); goTo(activeIndex + 1); }
        if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(activeIndex - 1); }
      }}
    >
      <div className={styles.heroCardShuffle__hoverArea} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} />
      <div className={styles.heroCardShuffle__background} aria-hidden="true">
        {images.map((src, index) => (
          <motion.img
            key={`background-${src}`}
            src={imageSource(index)}
            alt=""
            aria-hidden="true"
            onError={() => markImageFailed(index)}
            initial={false}
            animate={{ opacity: index === activeIndex ? 1 : 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.6, ease: 'easeInOut' }}
          />
        ))}
      </div>
      <div className={styles.heroCardShuffle__shade} aria-hidden="true" />

      {images.map((src, index) => {
        const slot = (index - activeIndex + 5) % 5;
        const position = positions[slot] || positions[0];
        const isActive = index === activeIndex;
        const isCrossing = index === transitIndex;
        const sideDistance = mobile ? 0.18 : (position.distance ?? 0);
        const x = position.side ? position.side * heroWidth * sideDistance : 0;
        const targetOpacity = isCrossing && position.far ? 0 : mobile && position.far ? 0 : position.opacity;
        return (
          <motion.button
            key={`card-${src}`}
            type="button"
            className={[styles.heroCardShuffle__card, position.far && styles.isFar, isActive && styles.isActive].filter(Boolean).join(' ')}
            aria-label={`Show ${title} photo ${index + 1} of ${count}`}
            aria-pressed={isActive}
            onClick={() => goTo(index)}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            drag={isActive && !reduceMotion ? 'x' : false}
            dragConstraints={{ left: -heroWidth * 0.38, right: heroWidth * 0.38 }}
            dragElastic={0.14}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60) goTo(activeIndex + 1);
              else if (info.offset.x > 60) goTo(activeIndex - 1);
            }}
            initial={false}
            animate={{
              x,
              rotate: position.rotate,
              scale: position.scale,
              opacity: targetOpacity,
              zIndex: isCrossing ? 1 : position.zIndex,
              filter: isActive ? 'brightness(1) saturate(1)' : 'brightness(.7) saturate(.55)',
            }}
            transition={reduceMotion ? { duration: 0 } : {
              x: spring,
              rotate: spring,
              scale: spring,
              opacity: fade,
              filter: fade,
              zIndex: { duration: 0 },
            }}
            style={{ left: mobile ? '10%' : '20%', willChange: 'transform' }}
          >
            <img
              src={imageSource(index)}
              alt={`${title} photo ${index + 1} of ${count}`}
              onError={() => markImageFailed(index)}
              loading={index === 0 ? 'eager' : 'lazy'}
              fetchpriority={index === 0 ? 'high' : 'auto'}
              draggable="false"
            />
          </motion.button>
        );
      })}

      <div className={styles.heroCardShuffle__dots} role="group" aria-label="Choose a photo">
        {images.map((_, index) => (
          <button
            key={`dot-${index}`}
            type="button"
            className={index === activeIndex ? styles.isActive : ''}
            aria-label={`Show photo ${index + 1} of ${count}`}
            aria-current={index === activeIndex ? 'true' : undefined}
            onClick={() => goTo(index)}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          />
        ))}
      </div>
    </div>
  );
}
