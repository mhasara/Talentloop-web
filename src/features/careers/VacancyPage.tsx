import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { CareersLayout, JobMeta } from './CareersLayout';
import { getPublicVacancies, type PublicVacancy } from './careersApi';

export function VacancyPage() {
  const { vacancySlug = '' } = useParams();
  const [vacancy, setVacancy] = useState<PublicVacancy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void getPublicVacancies(vacancySlug)
      .then(rows => { if (active) setVacancy(rows[0] ?? null); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'The role could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vacancySlug]);

  return (
    <CareersLayout>
      {loading ? <div className="career-state career-page-state" role="status"><span className="career-loader" />Loading role…</div>
        : error || !vacancy ? <div className="career-state career-page-state"><strong>This role is not available.</strong><span>{error || 'It may have closed or reached its application deadline.'}</span><Link to="/careers">Browse open positions</Link></div>
          : <>
            <section className="job-detail-hero">
              <Link className="back-link" to="/careers">← All open positions</Link>
              <span className="job-department">{vacancy.department}</span>
              <h1>{vacancy.title}</h1>
              <JobMeta location={vacancy.location} type={vacancy.employment_type} openings={vacancy.openings} />
            </section>
            <section className="job-detail-layout">
              <article className="job-description">
                <h2>About the role</h2>
                <p>{vacancy.description}</p>
                <h2>What we&apos;re looking for</h2>
                <ul>{vacancy.requirements.map(item => <li key={item}>{item}</li>)}</ul>
                <h2>Relevant skills</h2>
                <div className="skill-row skill-row-large">{vacancy.required_skills.map(skill => <span key={skill}>{skill}</span>)}</div>
              </article>
              <aside className="apply-panel">
                <span className="careers-kicker">Interested?</span>
                <h2>Apply for this role</h2>
                <p>Submit your details and PDF CV, then use your candidate account to follow every update.</p>
                <Link className="career-primary" to={`/apply/${vacancy.slug}`}>Start application</Link>
                <small>Applications close {new Date(`${vacancy.application_deadline}T00:00:00`).toLocaleDateString()}.</small>
              </aside>
            </section>
          </>}
    </CareersLayout>
  );
}

