import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { CareersLayout, JobMeta } from './CareersLayout';
import { candidateLocationKey, getPublicVacancies, resolveBrowserLocation, type PublicVacancy } from './careersApi';

const smartApplyKey = 'recruitment-system-smart-apply';

export function CareersPage() {
  const [vacancies, setVacancies] = useState<PublicVacancy[]>([]);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('ALL');
  const [location, setLocation] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [locationStatus, setLocationStatus] = useState<'locating' | 'ready' | 'unavailable'>('locating');
  const [profileName, setProfileName] = useState('Candidate profile');
  const [profileReady, setProfileReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(smartApplyKey) ?? 'null') as { firstName?: string; lastName?: string; email?: string } | null;
      if (saved && typeof saved === 'object') {
        setProfileName([saved.firstName, saved.lastName].filter(Boolean).join(' ') || 'Candidate profile');
        setProfileReady(Boolean(saved.firstName && saved.lastName && saved.email));
      }
    } catch { localStorage.removeItem(smartApplyKey); }

    const savedLocation = sessionStorage.getItem(candidateLocationKey);
    if (savedLocation) {
      setLocation(savedLocation);
      setLocationFilter(savedLocation);
      setLocationStatus('ready');
      return undefined;
    }
    void resolveBrowserLocation()
      .then(foundLocation => {
        sessionStorage.setItem(candidateLocationKey, foundLocation);
        setLocation(foundLocation);
        setLocationFilter(foundLocation);
        setLocationStatus('ready');
      })
      .catch(() => setLocationStatus('unavailable'));
    return undefined;
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void getPublicVacancies(undefined, locationFilter)
      .then(rows => { if (active) setVacancies(rows); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Vacancies could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [locationFilter]);

  function retryLocation() {
    setLocationStatus('locating');
    void resolveBrowserLocation()
      .then(foundLocation => {
        sessionStorage.setItem(candidateLocationKey, foundLocation);
        setLocation(foundLocation);
        setLocationFilter(foundLocation);
        setLocationStatus('ready');
      })
      .catch(() => setLocationStatus('unavailable'));
  }

  const departments = useMemo(() => [...new Set(vacancies.map(item => item.department))].sort(), [vacancies]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return vacancies.filter(item => (department === 'ALL' || item.department === department)
      && (!term || `${item.title} ${item.department} ${item.location} ${item.required_skills.join(' ')}`.toLowerCase().includes(term)));
  }, [department, search, vacancies]);

  return (
    <CareersLayout>
      <section className="careers-hero candidate-hero">
        <div className="careers-hero-copy">
          <span className="careers-kicker">Candidate journey center</span>
          <h1>Find work that fits your life.</h1>
          <p>Start with roles near you, widen the search whenever you want, and apply with a profile that remembers the details you have already shared.</p>
          <div className="hero-actions"><a className="career-primary" href="#open-positions-title">Explore vacancies <span aria-hidden="true">&rarr;</span></a><a className="hero-secondary" href="#candidate-profile">View my profile</a></div>
        </div>
        <div className="journey-preview" aria-label="Candidate journey steps">
          <div className="journey-preview-heading"><span className="journey-icon">01</span><div><strong>One profile, many applications</strong><span>Save the basics once. Review before every submission.</span></div></div>
          <div className="journey-line"><span className="journey-line-fill" /></div>
          <div className="journey-preview-steps"><span>Discover</span><span>Quick apply</span><span>Track progress</span></div>
        </div>
      </section>

      <section className="candidate-dashboard" aria-label="Candidate profile and actions">
        <aside className="candidate-profile-card" id="candidate-profile">
          <div className="profile-card-top"><span className="profile-avatar" aria-hidden="true">{profileName.slice(0, 1).toUpperCase()}</span><span className="profile-status">{profileReady ? 'Ready to apply' : 'Get started'}</span></div>
          <h2>{profileName}</h2>
          <p>{profileReady ? 'Your saved details can shorten the next application.' : 'Complete an application once and reuse your details on this device.'}</p>
          <div className="profile-progress"><span><i style={{ width: profileReady ? '72%' : '18%' }} /></span><strong>{profileReady ? '72%' : '18%'} complete</strong></div>
          <Link className="profile-action" to={filtered[0] ? `/apply/${filtered[0].slug}` : '/careers'}>{profileReady ? 'Continue to a role' : 'Build my profile'} <span aria-hidden="true">&rarr;</span></Link>
          <small>CV and consent are never stored in your browser.</small>
        </aside>
        <div className="candidate-actions-grid">
          <a className="candidate-action-card" href="#open-positions-title"><span className="action-symbol" aria-hidden="true">⌕</span><strong>Discover jobs</strong><span>Search by title, skill, department, or place.</span></a>
          <div className="candidate-action-card"><span className="action-symbol" aria-hidden="true">↗</span><strong>Smart Apply</strong><span>Saved details and CV suggestions reduce repeat typing.</span><b>{profileReady ? 'Profile ready' : 'Starts with your first application'}</b></div>
          <div className="candidate-action-card"><span className="action-symbol" aria-hidden="true">◷</span><strong>Stay informed</strong><span>Keep your private reference to check what happens next.</span><b>Human review at every decision</b></div>
        </div>
      </section>

      <section className="careers-content" aria-labelledby="open-positions-title">
        <div className="careers-heading">
          <div><span className="careers-kicker">Your opportunities</span><h2 id="open-positions-title" tabIndex={-1}>{locationFilter ? `Roles near ${location}` : 'All open vacancies'}</h2><p>{locationFilter ? 'Local, remote, and global roles are included. Switch to see every vacancy.' : 'Every currently published role, wherever it is based.'}</p></div>
          {!loading && !error && <span className="results-count" role="status">{filtered.length} {filtered.length === 1 ? 'vacancy' : 'vacancies'}</span>}
        </div>
        <div className="vacancy-view-switch" role="group" aria-label="Vacancy scope">
          <button type="button" className={locationFilter ? 'is-active' : ''} onClick={() => location && setLocationFilter(location)} disabled={!location}>{locationStatus === 'ready' ? `Near ${location}` : 'Near me'}</button>
          <button type="button" className={!locationFilter ? 'is-active' : ''} onClick={() => setLocationFilter('')}>All vacancies</button>
          {locationStatus === 'unavailable' && <button type="button" className="location-refresh" onClick={retryLocation}>Use my location</button>}
        </div>
        <div className="job-filters">
          <div className="job-filter-field"><label htmlFor="job-search">Search vacancies</label><input id="job-search" type="search" placeholder="Try “designer” or “data”" value={search} onChange={event => setSearch(event.target.value)} /></div>
          <div className="job-filter-field"><label htmlFor="job-department">Department</label><select id="job-department" value={department} onChange={event => setDepartment(event.target.value)}><option value="ALL">All departments</option>{departments.map(name => <option key={name} value={name}>{name}</option>)}</select></div>
          <div className="job-filter-field location-filter"><label>Location preference</label><div className="location-detected"><span>{locationStatus === 'locating' ? 'Finding your area…' : locationStatus === 'ready' ? location : 'Location not set'}</span>{locationStatus !== 'locating' && <button type="button" onClick={retryLocation}>{locationStatus === 'ready' ? 'Refresh' : 'Try again'}</button>}</div></div>
        </div>
        <div className="career-browser">
          {loading && <div className="career-state" role="status"><span className="career-loader" />Loading vacancies…</div>}
          {error && <div className="career-state career-error" role="alert"><strong>Vacancies are temporarily unavailable.</strong><span>Please try again in a moment.</span><button onClick={() => window.location.reload()}>Try again</button></div>}
          {!loading && !error && filtered.length === 0 && <div className="career-state"><strong>{locationFilter ? 'No roles match this area yet' : vacancies.length ? 'No vacancies match your search' : 'No open vacancies right now'}</strong><span>{locationFilter ? 'Try all vacancies to see opportunities beyond your location.' : vacancies.length ? 'Try another keyword or department.' : 'Please check back for new opportunities.'}</span>{(vacancies.length > 0 || locationFilter) && <button onClick={() => { setSearch(''); setDepartment('ALL'); setLocationFilter(''); }}>Show all vacancies</button>}</div>}
          <div className="job-list">
            {filtered.map(vacancy => <article key={vacancy.slug} className="job-listing">
              <div className="job-listing-main"><div className="job-listing-top"><span className="job-department">{vacancy.department}</span><span className="vacancy-fit">{locationFilter ? 'Near you' : /remote|global|worldwide/i.test(vacancy.location) ? 'Remote friendly' : 'Open role'}</span><code>{vacancy.reference}</code></div><h3><Link to={`/careers/${vacancy.slug}`}>{vacancy.title}</Link></h3><JobMeta location={vacancy.location} type={vacancy.employment_type} openings={vacancy.openings} /><div className="skill-row">{vacancy.required_skills.slice(0, 5).map(skill => <span key={skill}>{skill}</span>)}</div></div>
              <div className="job-listing-action"><small>Apply by {new Date(`${vacancy.application_deadline}T00:00:00`).toLocaleDateString()}</small><Link to={`/careers/${vacancy.slug}`}>View vacancy <span aria-hidden="true">&rarr;</span></Link></div>
            </article>)}
          </div>
        </div>
      </section>
    </CareersLayout>
  );
}
