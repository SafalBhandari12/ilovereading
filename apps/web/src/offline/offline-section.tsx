import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import { install, useInstallWay } from './install-app';
import { canInterrupt, useOfflineStatus } from './offline-status';
import type { OfflineActions, OfflineStatus } from './offline-status';
import { fileGroups, thisVersion, totalSize } from './this-version';
import { texts } from './texts';
import './offline.css';

type Offline = OfflineStatus & OfflineActions;

const isRepair = ({ last }: OfflineStatus) => last.purpose === 'check';

function buttonText(offline: OfflineStatus) {
  const { state, isPaused, isDamaged, problem } = offline;
  if (state === 'saving') return isRepair(offline) ? texts.checkingButton : texts.saving;
  if (problem) return texts.retry;
  if (isDamaged) return texts.repair;
  if (state === 'needed') return isPaused ? texts.resume : texts.save;
  return texts.check;
}

function statusText(offline: OfflineStatus) {
  const { state, isChecking, isPaused, isDamaged, problem, bytes = 0, total = 0, last } = offline;
  if (isChecking) return texts.statusChecking;
  if (state === 'saving') return isRepair(offline) ? texts.statusRepairing : texts.statusSaving;
  if (isDamaged || problem) return '';
  if (state === 'needed') return isPaused ? texts.statusPaused(bytes, total) : '';
  if (last.replaced > 0) return texts.statusReplaced(last.replaced);
  return isRepair(offline) ? texts.statusChecked : texts.statusReady;
}

/** Offline setup, updates and installing, for the settings page. */
export default function OfflineSection() {
  const offline = useOfflineStatus();
  const heading = useRef<HTMLHeadingElement>(null);
  // The chip in the menu leads here.
  useEffect(() => { if (window.location.hash === '#settings/offline') heading.current?.focus(); }, []);
  return (
    <section className="offline" id="offline" aria-labelledby="offline-title">
      <h2 id="offline-title" ref={heading} tabIndex={-1}>{texts.title}</h2>
      {offline.state === 'unsupported' ? <p>{texts.unsupported}</p> : <Setup offline={offline} />}
      {offline.state !== 'unsupported' && !offline.isChecking && offline.state !== 'needed' && <Updates offline={offline} />}
      <Install />
    </section>
  );
}

function Setup({ offline }: { offline: Offline }) {
  const { state, isChecking, isPausing, isDamaged, problem, update, bytes = 0, total = totalSize } = offline;
  const isSaving = state === 'saving';
  return (
    <>
      <p>{texts.intro}</p>
      {state === 'needed' && !isChecking && <Contents />}
      {isDamaged && !isSaving && !problem && <p role="alert">{update.phase === 'ready' ? texts.updateReadyDamaged : texts.damaged}</p>}
      {problem && !isSaving && <p role="alert">{texts.problem[problem]}</p>}
      <div className="controls">
        {/* One button for every step, so it keeps its focus. */}
        {!isChecking && (
          <ActionButton className={state === 'needed' || isDamaged ? 'primary' : undefined} disabled={isSaving} onClick={() => void offline.save()}>
            {buttonText(offline)}
          </ActionButton>
        )}
        {isSaving && !isRepair(offline) && (
          <ActionButton disabled={isPausing} onClick={() => void offline.pause()}>{isPausing ? texts.pausing : texts.pause}</ActionButton>
        )}
      </div>
      {isSaving && (
        <div className="offline-progress">
          <progress aria-label={isRepair(offline) ? texts.checkLabel : texts.progressLabel} max={Math.max(1, total)} value={bytes} />
          <span className="offline-muted">{texts.progress(bytes, total)}</span>
        </div>
      )}
      <p role="status">{statusText(offline)}</p>
    </>
  );
}

/** What the setup downloads, before it starts. */
function Contents() {
  const [free, setFree] = useState<number>();
  useEffect(() => {
    let isActive = true;
    navigator.storage.estimate().then(({ quota, usage = 0 }) => { if (isActive && quota !== undefined) setFree(Math.max(0, quota - usage)); }, () => undefined);
    return () => { isActive = false; };
  }, []);
  if (!thisVersion) return null;
  const { sizes } = thisVersion;
  return (
    <>
      <h3>{texts.whatTitle}</h3>
      <dl>
        {fileGroups.filter((group) => sizes[group] > 0).map((group) => (
          <div key={group}><dt>{texts.group[group]}</dt><dd>{texts.bytes(sizes[group])}</dd></div>
        ))}
        <div className="offline-total"><dt>{texts.total}</dt><dd>{texts.bytes(totalSize)}</dd></div>
      </dl>
      {free !== undefined && <p className="offline-muted">{texts.free(free)}</p>}
    </>
  );
}

function updateText({ update, isDamaged }: OfflineStatus) {
  switch (update.phase) {
    case 'none': return texts.updateNone;
    case 'looking': return texts.looking;
    case 'newest': return texts.newest;
    case 'unknown': return texts.lookFailed;
    case 'downloading': return texts.updateFound;
    case 'failed': return texts.updateFailed[update.problem ?? 'connection'];
    case 'ready': return isDamaged ? '' : texts.updateReady;
    case 'restarting': return texts.restarting;
    case 'stuck': return '';
  }
}

function Updates({ offline }: { offline: Offline }) {
  const { update } = offline;
  const isReady = update.phase === 'ready' || update.phase === 'restarting';
  const isWaiting = update.blockers.length > 0;
  return (
    <div className="offline-part" data-ready={isReady || undefined}>
      <h3>{texts.updateTitle}</h3>
      <p role="status">{updateText(offline)}</p>
      {update.phase === 'downloading' && Boolean(update.total) && (
        <div className="offline-progress">
          <progress aria-label={texts.updateProgressLabel} max={update.total} value={update.bytes ?? 0} />
          <span className="offline-muted">{texts.progress(update.bytes ?? 0, update.total ?? 0)}</span>
        </div>
      )}
      {isReady && update.tabs > 1 && <p className="offline-muted">{texts.tabs(update.tabs)}</p>}
      {isReady && isWaiting && <p role="alert">{texts.blocked(update.blockers)}</p>}
      {update.phase === 'stuck' && <p role="alert">{texts.restartFailed}</p>}
      <div className="controls">
        {isReady ? (
          <ActionButton className="primary" disabled={update.phase === 'restarting'} onClick={() => void offline.restart()}>{texts.restart}</ActionButton>
        ) : (
          <ActionButton disabled={['looking', 'downloading'].includes(update.phase)} onClick={() => void offline.lookForUpdate()}>{texts.lookNow}</ActionButton>
        )}
        {isReady && isWaiting && canInterrupt(update.blockers) && (
          <button type="button" onClick={() => void offline.restart(true)}>{texts.restartAnyway}</button>
        )}
      </div>
    </div>
  );
}

const installTexts = { ios: texts.installIos, mac: texts.installMac, other: texts.installOther } as const;

function Install() {
  const way = useInstallWay();
  return (
    <div className="offline-part">
      <h3>{texts.installTitle}</h3>
      {way === 'installed' ? <p>{texts.isInstalled}</p> : <p>{texts.installWhy}</p>}
      {way === 'button' && <button type="button" onClick={() => void install()}>{texts.install}</button>}
      {way !== 'button' && way !== 'installed' && <p>{installTexts[way]}</p>}
    </div>
  );
}
