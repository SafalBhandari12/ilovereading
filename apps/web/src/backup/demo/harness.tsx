// Test-only page: the backup section, the reminder and a few doors into the storage. See tests/backup.spec.ts.
import { createRoot } from 'react-dom/client';
import '../../theme';
import '../../style.css';
import { prepareBook } from '../../storage/prepare-book';
import { recoverStorage } from '../../storage/recover';
import { importPdf } from '../../storage/storage-jobs';
import { BackupReminder } from '../backup-reminder';
import BackupSection from '../backup-section';

const quiet = { signal: new AbortController().signal, onProgress: () => undefined };
const api = {
  /** Adds a PDF and prepares its text, like the app does. */
  async add(file: File, isPrepared: boolean) {
    const { book } = await importPdf(file, quiet);
    if (isPrepared) await prepareBook(book.id, { ...quiet, retry: false, onWaiting: () => undefined });
    return book.id;
  },
  recover: recoverStorage,
};
declare global { interface Window { backupDemo: typeof api } }
window.backupDemo = api;

const root = document.getElementById('root');
if (root) createRoot(root).render(<main><BackupReminder /><BackupSection /></main>);
void recoverStorage();
