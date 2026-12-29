import { createRoot } from 'react-dom/client';
import '../../style.css';
import '../../theme';
import TourInvite from '../tour-invite';

// The invitation as the library places it: above the books, and there also while a book is added.
createRoot(document.getElementById('root')!).render(<main><h1>Library</h1><TourInvite /><p>The books are below.</p></main>);
