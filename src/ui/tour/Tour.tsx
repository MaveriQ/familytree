'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { placeCard, type Box } from './place';
import { SKIPPED, type TourStep } from './steps';
import styles from './Tour.module.css';

type Measured = { target: Box | null; card: { width: number; height: number }; view: { width: number; height: number } };

/**
 * A modal walk through the page: dims it, lights up one element per stop and explains it.
 * `onSeen` is called once, on Finish or Skip; `onClose` when there is nothing left to show.
 */
export default function Tour({ steps, onStep, onSeen, onClose }: {
  steps: TourStep[]; onStep: (step: TourStep) => void; onSeen: () => void; onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [skipped, setSkipped] = useState(false);
  const step = skipped ? SKIPPED : steps[index];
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

  function finish() {
    onSeen();
    onClose();
  }
  /** Skip and Esc: first say where the tour can be found again, then close. */
  function dismiss() {
    if (skipped) { onClose(); return; }
    onSeen();
    setSkipped(true);
  }

  const target = measured?.target ?? null;
  const at = measured ? placeCard(target, measured.card, measured.view) : null;

  return (
    <dialog ref={dialogRef} className={`${styles.tour}${target ? '' : ` ${styles.dim}`}`} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClose={() => { // a browser may close it on Esc without asking
        if (dialogRef.current?.open) return;
        if (!skipped) dialogRef.current?.showModal();
        dismiss();
      }}>
      {target && <div className={styles.spotlight} aria-hidden="true"
        style={{ left: target.left - 4, top: target.top - 4, width: target.width + 8, height: target.height + 8 }} />}
      <div ref={cardRef} className={styles.card} data-testid="tour-card" style={at ? { left: at.left, top: at.top } : { opacity: 0 }}>
        {!skipped && <p className={styles.count}>{index + 1} of {steps.length}</p>}
        <h2 id={titleId}>{step.title}</h2>
        <p aria-live="polite">{step.body}</p>
        <div className={styles.buttons}>
          {skipped ? (
            <button type="button" className={styles.next} ref={nextRef} onClick={onClose}>Got it</button>
          ) : <>
            <button type="button" className={styles.skip} onClick={dismiss}>Skip</button>
            <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</button>
            <button type="button" className={styles.next} ref={nextRef} onClick={() => { if (last) finish(); else setIndex(index + 1); }}>
              {last ? 'Finish' : 'Next'}
            </button>
          </>}
        </div>
      </div>
    </dialog>
  );
}
