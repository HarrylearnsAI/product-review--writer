import type { ReactNode } from 'react';
import type { View } from '../types';
import { BookmarkIcon, HistoryIcon, HomeIcon, SettingsIcon, SparklesIcon, StoreIcon } from './Icons';

interface LeftRailProps {
  view: View;
  onNavigate: (view: View) => void;
  onOpenHistory: () => void;
}

const NAV: Array<{ id: View; label: string; icon: ReactNode }> = [
  { id: 'home', label: 'Home', icon: <HomeIcon /> },
  { id: 'saved', label: 'Saved', icon: <BookmarkIcon /> },
  { id: 'marketplaces', label: 'Marketplaces', icon: <StoreIcon /> },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon /> },
];

export function LeftRail({ view, onNavigate, onOpenHistory }: LeftRailProps) {
  return (
    <aside className="rail" aria-label="Primary navigation">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <SparklesIcon size={18} />
        </span>
        <span className="brand-text">
          <span className="brand-name">Review Writer</span>
          <span className="brand-sub">Buyer review studio</span>
        </span>
      </div>

      <div className="rail-label">Workspace</div>
      <nav className="rail-nav">
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item ${view === item.id ? 'active' : ''}`}
            aria-current={view === item.id ? 'page' : undefined}
            title={item.label}
            onClick={() => onNavigate(item.id)}
          >
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-text">{item.label}</span>
          </button>
        ))}
        <button type="button" className="nav-item" title="Review history" onClick={onOpenHistory}>
          <span className="nav-icon">
            <HistoryIcon />
          </span>
          <span className="nav-text">History</span>
        </button>
      </nav>

      <div className="rail-spacer" />

      <div className="rail-tip">
        <span className="rail-tip-icon" aria-hidden="true">
          <SparklesIcon size={15} />
        </span>
        <div>
          <div className="rail-tip-title">Make it yours</div>
          <p>Add a line about your own experience — the writer blends it into the review as your impression.</p>
        </div>
      </div>

      <div className="profile" title="Local workspace">
        <span className="avatar" aria-hidden="true">
          RW
        </span>
        <span className="profile-text">
          <span className="profile-name">My studio</span>
          <span className="profile-sub">Local history</span>
        </span>
        <span className="plan-chip">Free plan</span>
      </div>
    </aside>
  );
}
