import { useCallback, useEffect, useRef, type CSSProperties } from 'react';

type ProfileCardProps = {
  avatarUrl?: string; name?: string; title?: string; handle?: string; status?: string; contactText?: string;
  showUserInfo?: boolean; enableTilt?: boolean; className?: string; onContactClick?: () => void;
  innerGradient?: string; behindGlowEnabled?: boolean; behindGlowColor?: string;
};

export function ProfileCard({ avatarUrl, name = 'Your next chapter', title = 'Candidate profile', handle = 'future-teammate', status = 'Applications open', contactText = 'Explore roles', showUserInfo = true, enableTilt = true, className = '', onContactClick, innerGradient = 'linear-gradient(145deg,#e9f8f1 0%,#dfeafa 55%,#f3eafa 100%)', behindGlowEnabled = true, behindGlowColor = 'rgba(89,190,151,.3)' }: ProfileCardProps) {
  const cardRef = useRef<HTMLElement>(null);
  const frame = useRef<number | null>(null);
  const setPoint = useCallback((x: number, y: number) => {
    const card = cardRef.current; if (!card) return; const rect = card.getBoundingClientRect();
    const px = Math.min(100,Math.max(0,x/Math.max(rect.width,1)*100)), py = Math.min(100,Math.max(0,y/Math.max(rect.height,1)*100));
    card.style.setProperty('--pc-x',`${px}%`); card.style.setProperty('--pc-y',`${py}%`); card.style.setProperty('--pc-rx',`${(50-py)/10}deg`); card.style.setProperty('--pc-ry',`${(px-50)/12}deg`);
  },[]);
  useEffect(()=>()=>{if(frame.current)cancelAnimationFrame(frame.current);},[]);
  const move=(event:React.PointerEvent<HTMLElement>)=>{if(!enableTilt||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const rect=event.currentTarget.getBoundingClientRect();if(frame.current)cancelAnimationFrame(frame.current);frame.current=requestAnimationFrame(()=>setPoint(event.clientX-rect.left,event.clientY-rect.top));};
  const style={ '--pc-gradient':innerGradient,'--pc-glow':behindGlowColor } as CSSProperties;
  return <div className={`rb-profile-wrap ${className}`.trim()} style={style}><section ref={cardRef} className="rb-profile-card" onPointerMove={move} onPointerEnter={event=>event.currentTarget.classList.add('is-active')} onPointerLeave={event=>{event.currentTarget.classList.remove('is-active');event.currentTarget.style.setProperty('--pc-rx','0deg');event.currentTarget.style.setProperty('--pc-ry','0deg');}}>
    {behindGlowEnabled&&<span className="rb-profile-glow" aria-hidden="true"/>}<div className="rb-profile-surface"><div className="rb-profile-grid" aria-hidden="true"/><div className="rb-profile-orbit" aria-hidden="true"><span/><span/><span/></div><div className="rb-profile-avatar">{avatarUrl?<img src={avatarUrl} alt=""/>:<span aria-hidden="true">{name.split(/\s+/).map(part=>part[0]).slice(0,2).join('').toUpperCase()}</span>}</div><div className="rb-profile-heading"><small>Opportunity profile</small><h3>{name}</h3><p>{title}</p></div>{showUserInfo&&<div className="rb-profile-info"><div><strong>@{handle}</strong><span><i/> {status}</span></div><button type="button" onClick={onContactClick}>{contactText}</button></div>}</div>
  </section></div>;
}
