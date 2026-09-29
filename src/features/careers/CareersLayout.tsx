import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import './careers.css';
import './careers-modern.css';

export function CareersLayout({ children }: { children: ReactNode }) {
  return (
    <main className="careers-page">
      <header className="careers-nav">
        <Link className="careers-brand" to="/careers" aria-label="Recruitment System careers home">
          <span aria-hidden="true">∞</span>
          <span>Recruitment System</span>
        </Link>
        <nav className="careers-nav-actions" aria-label="Candidate and staff navigation"><Link className="journey-nav-link" to="/candidate-journey">Journey Center</Link><Link className="staff-login-link" to="/login">Staff sign in</Link></nav>
      </header>
      {children}
      <footer className="careers-footer">
        <span>Recruitment System</span>
        <span>Your information is private. Our team reviews every application.</span>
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
