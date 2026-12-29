import { createRoot } from 'react-dom/client';
import { startBackgroundWork } from './library/background-work';
import { Shell } from './shell/shell';
import './theme';
import './style.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(<Shell />);
void startBackgroundWork();
