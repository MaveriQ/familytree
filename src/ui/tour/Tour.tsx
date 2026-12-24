'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { placeCard, type Box } from './place';
import type { TourStep } from './steps';
import styles from './Tour.module.css';

type Measured = { target: Box | null; card: { width: number; height: number }; view: { width: number; height: number } };

/** A modal walk through the page: dims it, lights up one element per stop and explains it. */
export default function Tour({ steps, onStep, onClose }: { steps: TourStep[]; onStep: (step: TourStep) => void; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const step = steps[index];
  const last = index === steps.length - 1;
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { // never closed here: unmounting removes it, and closing would read as Skip
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);
  useEffect(() => {
    onStep(step);
    nextRef.current?.focus();
  }, [step, onStep]);

  // Measured every frame: targets load late, the tree pans and zooms, windows resize and phones rotate.
  useEffect(() => {
    let frame = 0, was = '', scrolledAt = '';
    const measure = () => {
      const element = document.querySelector(step.target);
      let r = element?.getBoundingClientRect();
      const panel = element?.closest('#person-details-panel'); // never scroll to a tree node: that would shift the canvas
      if (element && panel && r?.height) { // no height means the panel has yet to open
        // Scroll again whenever the room changes: the panel opening, a resize, a rotation.
        const room = `${window.innerWidth}x${window.innerHeight} ${panel.clientWidth}x${panel.clientHeight}`;
        if (room !== scrolledAt) {
          scrolledAt = room;
          element.scrollIntoView({ block: 'nearest' });
          r = element.getBoundingClientRect();
        }
      }
      const next: Measured = {
        target: r && r.width && r.height ? { left: r.left, top: r.top, width: r.width, height: r.height } : null,
        card: { width: cardRef.current?.offsetWidth ?? 0, height: cardRef.current?.offsetHeight ?? 0 },
        view: { width: document.documentElement.clientWidth, height: window.innerHeight },
      };
      const key = JSON.stringify(next);
      if (key !== was) { was = key; setMeasured(next); }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  const target = measured?.target ?? null;
  const at = measured ? placeCard(target, measured.card, measured.view) : null;

  return (
    <dialog ref={dialogRef} className={`${styles.tour}${target ? '' : ` ${styles.dim}`}`} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClose={() => { if (!dialogRef.current?.open) onClose(); }}>
      {target && <div className={styles.spotlight} aria-hidden="true"
        style={{ left: target.left - 4, top: target.top - 4, width: target.width + 8, height: target.height + 8 }} />}
      <div ref={cardRef} className={styles.card} data-testid="tour-card" style={at ? { left: at.left, top: at.top } : { opacity: 0 }}>
        <p className={styles.count}>{index + 1} of {steps.length}</p>
        <h2 id={titleId}>{step.title}</h2>
        <p aria-live="polite">{step.body}</p>
        <div className={styles.buttons}>
          <button type="button" className={styles.skip} onClick={onClose}>Skip</button>
          <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
          <button type="button" className={styles.next} ref={nextRef} onClick={() => { if (last) onClose(); else setIndex(index + 1); }}>
            {last ? 'Finish' : 'Next'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
