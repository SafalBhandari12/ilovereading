// Test-only page: the feedback form, and the section for the settings. See tests/feedback.spec.ts.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../theme';
import '../../style.css';
import '../../settings-view/settings.css';
import FeedbackSection from '../feedback-section';
import FeedbackView from '../feedback-view';

const isForm = () => window.location.hash === '#feedback';

function Demo() {
  const [showsForm, setShowsForm] = useState(isForm);
  useEffect(() => {
    const follow = () => setShowsForm(isForm());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  return <main>{showsForm ? <FeedbackView /> : <div className="settings-content"><FeedbackSection /></div>}</main>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Demo />);
