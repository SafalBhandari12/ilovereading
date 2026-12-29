import { lazy, Suspense, useState } from 'react';
import { ErrorBoundary } from '../shell/error-boundary';
import { useTourState } from './tour-state';

const Tour = lazy(() => import('./tour'));

/** Starts the tour, or goes on where it was left. The words belong to the place that shows it. */
export function TourButton({ start, resume, className }: { start: string; resume?: string; className?: string }) {
  const state = useTourState();
  const [openAt, setOpenAt] = useState<number | null>(null);
  const canResume = resume !== undefined && state?.status === 'left' && state.step > 0;
  return (
    <>
      {canResume && <button type="button" className="primary" onClick={() => setOpenAt(state.step)}>{resume}</button>}
      <button type="button" className={className} onClick={() => setOpenAt(0)}>{start}</button>
      {openAt !== null && (
        <ErrorBoundary><Suspense fallback={null}><Tour firstStep={openAt} onClose={() => setOpenAt(null)} /></Suspense></ErrorBoundary>
      )}
    </>
  );
}
