import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import '../../components/react-bits/react-bits.css';
import './careers.css';
import './careers-modern.css';

export function CareersLayout({ children }: { children: ReactNode }) {
  return (
    <main className="careers-page">
      <header className="careers-nav">
        <Link className="careers-brand" to="/careers" aria-label="Recruitment System careers home">
          <span aria-hidden="true">∞</span>
          <span>Recruitment System <small>Careers</small></span>
        </Link>
        <Link className="staff-login-link" to="/login">Staff sign in</Link>
      </header>
      {children}
      <footer className="careers-footer">
        <span>Recruitment System Careers</span>
        <span>Applications are reviewed by people. AI tools do not make hiring decisions.</span>
      </footer>
    </main>
  );
}

export function JobMeta({ location, type, openings }: { location: string; type: string; openings: number }) {
  return (
    <div className="job-meta">
      <span>{location}</span>
      <span>{type.replaceAll('_', ' ').toLowerCase()}</span>
      <span>{openings} {openings === 1 ? 'opening' : 'openings'}</span>
    </div>
  );
}
