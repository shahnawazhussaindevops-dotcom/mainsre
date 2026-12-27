'use client';

// Keeps the page usable when WebGL is unavailable or a scene throws.
import { Component, type ReactNode } from 'react';

interface State { failed: boolean }

export class SceneBoundary extends Component<{ children: ReactNode; height: number; label?: string }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div style={{ height: this.props.height }} className="grid place-items-center rounded-xl border border-dashed border-white/10 text-center text-xs text-mist-400">
          <div>
            <div className="mb-1 text-mist-300">3D view unavailable</div>
            <div>{this.props.label ?? 'WebGL could not start in this browser.'} The data panels still work.</div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
