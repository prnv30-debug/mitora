'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

const STAGGER_MS = 70;
const formatters = new Map<number, Intl.NumberFormat>();

function formatCount(value: number, decimals: number, suffix: string) {
  let formatter = formatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatters.set(decimals, formatter);
  }
  return `${formatter.format(value)}${suffix}`;
}

export default function LedgerReveal({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const targets = [...root.querySelectorAll<HTMLElement>('[data-reveal]')];
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!targets.length || !('IntersectionObserver' in window) || motion.matches) return;

    const groups = new Map<Element | null, number>();
    for (const target of targets) {
      const parent = target.parentElement;
      const index = groups.get(parent) ?? 0;
      target.style.setProperty('--ri', String(Math.min(index, 6)));
      groups.set(parent, index + 1);
      target.dataset.revealState = 'hidden';
    }
    root.dataset.revealReady = 'true';

    const frames = new Set<number>();
    const timers = new Set<number>();

    const setFinalCounters = (target: HTMLElement) => {
      for (const counter of target.querySelectorAll<HTMLElement>('[data-count]')) {
        counter.textContent = formatCount(
          Number(counter.dataset.count ?? 0),
          Number(counter.dataset.decimals ?? 0),
          counter.dataset.suffix ?? '',
        );
      }
    };

    const runCounters = (target: HTMLElement) => {
      for (const counter of target.querySelectorAll<HTMLElement>('[data-count]')) {
        const end = Number(counter.dataset.count ?? 0);
        const decimals = Number(counter.dataset.decimals ?? 0);
        const suffix = counter.dataset.suffix ?? '';
        const started = performance.now();
        const duration = 1300;
        let frame = 0;
        const tick = (now: number) => {
          frames.delete(frame);
          const progress = Math.min(1, (now - started) / duration);
          const eased = 1 - Math.pow(1 - progress, 4);
          counter.textContent = formatCount(end * eased, decimals, suffix);
          if (progress < 1) {
            frame = requestAnimationFrame(tick);
            frames.add(frame);
          }
        };
        frame = requestAnimationFrame(tick);
        frames.add(frame);
      }
    };

    const reveal = (target: HTMLElement) => {
      if (target.dataset.revealState === 'visible') return;
      target.dataset.revealState = 'visible';
      if (target.querySelector('[data-count]')) {
        const delay = Number(target.style.getPropertyValue('--ri') || 0) * STAGGER_MS;
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          if (!motion.matches) runCounters(target);
        }, delay);
        timers.add(timer);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target as HTMLElement;
          observer.unobserve(target);
          reveal(target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );

    for (const target of targets) observer.observe(target);

    const onMotionChange = () => {
      if (!motion.matches) return;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const frame of frames) cancelAnimationFrame(frame);
      frames.clear();
      for (const target of targets) {
        target.dataset.revealState = 'visible';
        setFinalCounters(target);
      }
      observer.disconnect();
    };

    motion.addEventListener('change', onMotionChange);

    return () => {
      observer.disconnect();
      motion.removeEventListener('change', onMotionChange);
      for (const timer of timers) clearTimeout(timer);
      for (const frame of frames) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={rootRef} className="lp-ledger">
      {children}
    </div>
  );
}
