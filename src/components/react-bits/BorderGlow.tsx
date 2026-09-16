import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

type BorderGlowProps = {
  children: ReactNode; className?: string; edgeSensitivity?: number; glowColor?: string;
  backgroundColor?: string; borderRadius?: number; glowRadius?: number; glowIntensity?: number;
  coneSpread?: number; animated?: boolean; colors?: string[]; fillOpacity?: number;
};
const positions = ['80% 55%', '69% 34%', '8% 6%', '41% 38%', '86% 85%', '82% 18%', '51% 4%'];
const colorMap = [0, 1, 2, 0, 1, 2, 1];
const mesh = (colors: string[]) => positions.map((position, index) => `radial-gradient(at ${position},${colors[Math.min(colorMap[index], colors.length - 1)]} 0,transparent 50%)`);

export function BorderGlow({ children, className = '', edgeSensitivity = 30, glowColor = '160 55 55', backgroundColor = '#ffffff', borderRadius = 18, glowRadius = 28, glowIntensity = .45, coneSpread = 25, animated = false, colors = ['#78d6b3','#b6e4f6','#cabcf6'], fillOpacity = .15 }: BorderGlowProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [angle, setAngle] = useState(45);
  const [proximity, setProximity] = useState(0);
  const [intro, setIntro] = useState(animated);
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (!animated || reducedMotion) return;
    const timer = window.setTimeout(() => setIntro(false), 1400);
    return () => window.clearTimeout(timer);
  }, [animated, reducedMotion]);
  const move = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const card = cardRef.current; if (!card) return; const rect = card.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top, cx = rect.width / 2, cy = rect.height / 2;
    const dx = x - cx, dy = y - cy;
    const kx = dx === 0 ? Infinity : cx / Math.abs(dx), ky = dy === 0 ? Infinity : cy / Math.abs(dy);
    setProximity(Math.min(Math.max(1 / Math.min(kx, ky), 0), 1));
    setAngle((Math.atan2(dy, dx) * 180 / Math.PI + 450) % 360);
  }, []);
  const introVisible = intro && !reducedMotion;
  const visible = hovered || introVisible;
  const opacity = visible ? Math.max(introVisible ? .7 : 0, (proximity * 100 - edgeSensitivity) / (100 - edgeSensitivity)) : 0;
  const gradients = mesh(colors);
  const style = { '--rb-glow-angle': `${angle}deg`, '--rb-glow-opacity': opacity, '--rb-glow-radius': `${glowRadius}px`, '--rb-card-radius': `${borderRadius}px`, '--rb-card-bg': backgroundColor, '--rb-glow-fill': opacity * fillOpacity, '--rb-glow-shadow': `0 0 ${glowRadius}px hsl(${glowColor} / ${Math.min(glowIntensity, 1) * 35}%)`, '--rb-mesh': gradients.join(',') } as CSSProperties;
  return <div ref={cardRef} onPointerMove={move} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)} className={`rb-border-glow ${introVisible ? 'is-sweeping' : ''} ${className}`.trim()} style={style}>
    <div className="rb-border-glow-border" style={{ maskImage: `conic-gradient(from var(--rb-glow-angle),black ${coneSpread}%,transparent ${coneSpread + 15}%,transparent ${85 - coneSpread}%,black ${100 - coneSpread}%)` }} />
    <span className="rb-border-glow-shadow" aria-hidden="true" /><div className="rb-border-glow-content">{children}</div>
  </div>;
}
