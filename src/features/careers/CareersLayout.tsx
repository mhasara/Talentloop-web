import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';

import './careers.css';
import './careers-modern.css';
import '../../redesign.css';

export function CareersLayout({ children }: { children: ReactNode }) {
  const candidatePage=useLocation().pathname.startsWith('/candidate/');
  return (
    <main className="careers-page">
      <header className="careers-nav">
        <Link className="careers-brand" to="/careers" aria-label="Recruitment System careers home">
          <span aria-hidden="true">∞</span>
          <span>Recruitment System</span>
        </Link>
        {!candidatePage && <nav className="careers-nav-actions" aria-label="Public navigation"><Link className="journey-nav-link" to="/candidate/dashboard">Candidate dashboard</Link><Link className="staff-login-link" to="/login">Staff sign in</Link></nav>}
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
