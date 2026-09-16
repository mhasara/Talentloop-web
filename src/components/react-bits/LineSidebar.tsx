import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

type LineSidebarProps = {
  items: string[]; accentColor?: string; textColor?: string; markerColor?: string;
  showIndex?: boolean; showMarker?: boolean; proximityRadius?: number; maxShift?: number;
  markerLength?: number; itemGap?: number; fontSize?: number; smoothing?: number;
  defaultActive?: number; onItemClick?: (index: number, label: string) => void; className?: string;
};

export function LineSidebar({ items, accentColor = '#176b53', textColor = '#607069', markerColor = '#c9d6d1', showIndex = true, showMarker = true, proximityRadius = 100, maxShift = 18, markerLength = 44, itemGap = 16, fontSize = .9, smoothing = 100, defaultActive = 0, onItemClick, className = '' }: LineSidebarProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<Array<HTMLLIElement | null>>([]);
  const targets = useRef<number[]>([]);
  const current = useRef<number[]>([]);
  const raf = useRef<number | null>(null);
  const last = useRef(0);
  const [active, setActive] = useState(defaultActive);
  const animateFrame = useCallback(function runFrame(now: number) {
    const delta = Math.min((now - last.current) / 1000, .05); last.current = now;
    const factor = 1 - Math.exp(-delta / Math.max(smoothing / 1000, .001)); let moving = false;
    itemRefs.current.forEach((element, index) => { if (!element) return; const target = Math.max(targets.current[index] || 0, active === index ? 1 : 0); const next = (current.current[index] || 0) + (target - (current.current[index] || 0)) * factor; current.current[index] = Math.abs(target - next) < .002 ? target : next; element.style.setProperty('--effect', current.current[index].toFixed(4)); if (current.current[index] !== target) moving = true; });
    raf.current = moving ? requestAnimationFrame(runFrame) : null;
  }, [active, smoothing]);
  const start = useCallback(() => { if (raf.current) cancelAnimationFrame(raf.current); last.current = performance.now(); raf.current = requestAnimationFrame(animateFrame); }, [animateFrame]);
  useEffect(() => { start(); return () => { if (raf.current) cancelAnimationFrame(raf.current); }; }, [start]);
  const style = { '--line-accent': accentColor, '--line-text': textColor, '--line-marker': markerColor, '--line-shift': `${maxShift}px`, '--line-length': `${markerLength}px`, '--line-gap': `${itemGap}px`, '--line-size': `${fontSize}rem` } as CSSProperties;
  return <nav className={`rb-line-sidebar ${showMarker ? 'has-marker' : ''} ${className}`.trim()} style={style} aria-label="Job departments">
    <ul ref={listRef} onPointerMove={event => { const rect = event.currentTarget.getBoundingClientRect(); const y = event.clientY - rect.top; itemRefs.current.forEach((element, index) => { if (!element) return; const distance = Math.abs(y - element.offsetTop - element.offsetHeight / 2); const p = Math.max(0, 1 - distance / proximityRadius); targets.current[index] = p * p * (3 - 2 * p); }); start(); }} onPointerLeave={() => { targets.current = items.map(() => 0); start(); }}>
      {items.map((label, index) => <li key={label} ref={element => { itemRefs.current[index] = element; }} aria-current={active === index ? 'true' : undefined}>
        {showMarker && <span className="rb-line-marker" aria-hidden="true" />}
        <button type="button" onClick={() => { setActive(index); onItemClick?.(index, label); }}>{showIndex && <small>{String(index + 1).padStart(2, '0')}</small>}<span>{label}</span></button>
      </li>)}
    </ul>
  </nav>;
}
