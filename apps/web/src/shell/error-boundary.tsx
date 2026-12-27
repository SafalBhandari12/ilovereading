import { Component } from 'react';
import type { ReactNode } from 'react';
import { texts } from './texts';

/** Keeps a failure inside its own view, so that the rest of the app and an open book go on. */
export class ErrorBoundary extends Component<{ children: ReactNode; isHidden?: boolean }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    if (!this.state.hasFailed) return this.props.children;
    if (this.props.isHidden) return null;
    return (
      <section className="shell-failure" role="alert">
        <h2>{texts.failedTitle}</h2>
        <p>{texts.failedText}</p>
        <div className="controls">
          {/* A part of the app that did not load is only asked for again by a new page. */}
          <button type="button" className="primary" onClick={() => window.location.reload()}>{texts.reload}</button>
          <a className="button" href="#library" onClick={() => this.setState({ hasFailed: false })}>{texts.toLibrary}</a>
        </div>
      </section>
    );
  }
}
