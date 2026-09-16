import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { BorderGlow } from '../../components/react-bits/BorderGlow';
import { Folder } from '../../components/react-bits/Folder';
import { FoldText } from '../../components/react-bits/FoldText';
import { LineSidebar } from '../../components/react-bits/LineSidebar';
import { ProfileCard } from '../../components/react-bits/ProfileCard';
import { SpecularButton } from '../../components/react-bits/SpecularButton';
import { SplitText } from '../../components/react-bits/SplitText';
import { CareersLayout, JobMeta } from './CareersLayout';
import { getPublicVacancies, type PublicVacancy } from './careersApi';

export function CareersPage() {
  const [vacancies, setVacancies] = useState<PublicVacancy[]>([]);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void getPublicVacancies()
      .then(rows => { if (active) setVacancies(rows); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Vacancies could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const departments = useMemo(() => [...new Set(vacancies.map(item => item.department))].sort(), [vacancies]);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return vacancies.filter(item => (department === 'ALL' || item.department === department)
      && (!term || `${item.title} ${item.department} ${item.location} ${item.required_skills.join(' ')}`.toLowerCase().includes(term)));
  }, [department, search, vacancies]);

  return (
    <CareersLayout>
      <section className="careers-hero">
        <div className="careers-hero-copy">
          <span className="careers-kicker"><i /> Thoughtful work. Real growth.</span>
          <h1><FoldText text="Build what matters, with people who care." splitBy="word" hinge="top" duration={0.72} stagger={0.075} perspective={850} creaseShading={0.28} fontSize="inherit" fontWeight={750} color="inherit" /></h1>
          <SplitText tag="p" text="Find a role where your ideas are heard, your craft keeps growing, and the work makes a meaningful difference." splitType="words" delay={28} duration={0.7} from={{ opacity: 0, y: 22 }} to={{ opacity: 1, y: 0 }} threshold={0} rootMargin="0px" textAlign="left" />
          <div className="careers-hero-actions">
            <SpecularButton size="lg" radius={14} tint="#176b53" autoAnimate onClick={() => document.getElementById('open-positions-title')?.scrollIntoView({ behavior: 'smooth' })}>Explore open roles <span aria-hidden="true">↘</span></SpecularButton>
            <span className="hero-trust"><i>✓</i> Secure, private applications</span>
          </div>
          <div className="hero-metrics"><span><strong>{vacancies.length || '—'}</strong> roles open</span><span><strong>Human</strong> reviewed</span><span><strong>Private</strong> CV storage</span></div>
        </div>
        <div className="careers-hero-art" aria-label="Candidate opportunity profile">
          <span className="hero-float hero-float-one">New opportunities</span><span className="hero-float hero-float-two">People-first hiring</span>
          <ProfileCard name="Your next chapter" title="Starts with one thoughtful application" handle="future-teammate" status="Applications open" contactText="View roles" onContactClick={() => document.getElementById('open-positions-title')?.scrollIntoView({ behavior: 'smooth' })} />
        </div>
      </section>

      <section className="application-journey" aria-label="Application journey">
        <div className="journey-folder"><Folder color="#78c8aa" size={1.3} items={[<span key="cv">CV</span>,<span key="profile">Profile</span>,<span key="role">Role</span>]} /></div>
        <div className="journey-copy"><span className="careers-kicker">One clear application</span><h2>Your experience, organized with care.</h2><p>Choose a role, share the essentials, and receive a private reference you can keep.</p></div>
        <ol><li><span>01</span>Explore</li><li><span>02</span>Apply securely</li><li><span>03</span>Human review</li></ol>
      </section>

      <section className="careers-content" aria-labelledby="open-positions-title">
        <div className="careers-heading">
          <div><span className="careers-kicker">Find your place</span><h2 id="open-positions-title">Open positions</h2><p>Search by craft, skill, team or location.</p></div>
          <div className="job-filters">
            <label><span>Search jobs</span><input type="search" placeholder="Title, skill or location" value={search} onChange={event => setSearch(event.target.value)} /></label>
          </div>
        </div>

        <div className="career-browser">
          <aside className="career-departments"><span>Departments</span><LineSidebar key={departments.join('|')} items={['All roles', ...departments]} defaultActive={0} showIndex={false} markerLength={34} itemGap={13} maxShift={10} onItemClick={(_, label) => setDepartment(label === 'All roles' ? 'ALL' : label)} /></aside>
          <div>
            {loading && <div className="career-state" role="status"><span className="career-loader" />Loading open positions…</div>}
            {error && <div className="career-state career-error" role="alert"><strong>Jobs are temporarily unavailable.</strong><span>{error}</span><button onClick={() => window.location.reload()}>Try again</button></div>}
            {!loading && !error && filtered.length === 0 && <div className="career-state"><strong>No matching roles</strong><span>Try a different search or check back later.</span></div>}
            <div className="job-list">
              {filtered.map((vacancy, index) => <BorderGlow key={vacancy.slug} className="job-glow-card" backgroundColor="#ffffff" borderRadius={18} edgeSensitivity={34} glowColor="158 58 50" glowRadius={24} glowIntensity={0.32} animated={index === 0} colors={['#8bd8bc','#b6d9f5','#dac8f3']}>
                <article className="job-listing">
                  <div>
                    <div className="job-listing-top"><span className="job-department">{vacancy.department}</span><code>{vacancy.reference}</code></div>
                    <h3><Link to={`/careers/${vacancy.slug}`}>{vacancy.title}</Link></h3>
                    <JobMeta location={vacancy.location} type={vacancy.employment_type} openings={vacancy.openings} />
                    <div className="skill-row">{vacancy.required_skills.slice(0, 5).map(skill => <span key={skill}>{skill}</span>)}</div>
                  </div>
                  <div className="job-listing-action">
                    <small>Apply by {new Date(`${vacancy.application_deadline}T00:00:00`).toLocaleDateString()}</small>
                    <Link to={`/careers/${vacancy.slug}`}>View role <span aria-hidden="true">↗</span></Link>
                  </div>
                </article>
              </BorderGlow>)}
            </div>
          </div>
        </div>
      </section>
    </CareersLayout>
  );
}
