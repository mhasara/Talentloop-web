import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';

gsap.registerPlugin(ScrollTrigger);

type Hinge = 'top' | 'bottom' | 'left' | 'right';
type SplitBy = 'char' | 'word' | 'line';
type Trigger = 'mount' | 'hover' | 'scroll' | 'loop';
type FoldTextProps = {
  text?: string;
  splitBy?: SplitBy;
  hinge?: Hinge;
  duration?: number;
  stagger?: number;
  ease?: string;
  perspective?: number;
  creaseShading?: number;
  trigger?: Trigger;
  fontSize?: string | number;
  fontWeight?: string | number;
  color?: string;
  className?: string;
  style?: CSSProperties;
};

const hingeConfig: Record<Hinge, { origin: string; rotateX: number; rotateY: number }> = {
  top: { origin: '50% 0%', rotateX: -92, rotateY: 0 },
  bottom: { origin: '50% 100%', rotateX: 92, rotateY: 0 },
  left: { origin: '0% 50%', rotateX: 0, rotateY: 92 },
  right: { origin: '100% 50%', rotateX: 0, rotateY: -92 },
};

export function FoldText({
  text = 'Design unfolds', splitBy = 'char', hinge = 'top', duration = 0.65,
  stagger = 0.045, ease = 'power3.out', perspective = 700, creaseShading = 0.55,
  trigger = 'mount', fontSize = 80, fontWeight = 800, color = 'currentColor',
  className = '', style = {},
}: FoldTextProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const config = hingeConfig[hinge];
  const safeCrease = Math.min(1, Math.max(0, creaseShading));
  const safePerspective = Math.max(120, perspective);

  const segments = useMemo(() => {
    const panel = (content: string, key: string, split: SplitBy): ReactNode => (
      <span className="rb-fold-segment" data-fold-split={split} key={key} style={{ '--fold-perspective': `${safePerspective}px` } as CSSProperties}>
        <span className="rb-fold-piece" data-fold-hinge={hinge} style={{ transformOrigin: config.origin }}>{content || '\u00a0'}</span>
      </span>
    );
    if (splitBy === 'line') return text.split('\n').map((line, index) => <span className="rb-fold-line" key={index}>{panel(line, `line-${index}`, 'line')}</span>);
    if (splitBy === 'word') return text.split(/(\s+)/).map((part, index) => /^\s+$/.test(part)
      ? <span className="rb-fold-space" key={index}>{part.replace(/ /g, '\u00a0')}</span>
      : panel(part, `word-${index}`, 'word'));
    return Array.from(text).map((character, index) => character === '\n'
      ? <br key={index} />
      : panel(character === ' ' ? '\u00a0' : character, `char-${index}`, 'char'));
  }, [config.origin, hinge, safePerspective, splitBy, text]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const pieces = Array.from(root.querySelectorAll<HTMLElement>('.rb-fold-piece'));
    if (!pieces.length) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      gsap.set(pieces, { opacity: 1, rotateX: 0, rotateY: 0 });
      return;
    }
    const fromVars = { opacity: 0, rotateX: config.rotateX, rotateY: config.rotateY, '--fold-crease': safeCrease, transformOrigin: config.origin, force3D: true };
    const toVars = { opacity: 1, rotateX: 0, rotateY: 0, '--fold-crease': 0, duration, ease, stagger, clearProps: 'willChange' };
    const stop = () => { timelineRef.current?.kill(); timelineRef.current = null; gsap.killTweensOf(pieces); };
    const play = (repeat = false) => { stop(); timelineRef.current = gsap.timeline({ repeat: repeat ? -1 : 0, repeatDelay: 0.8 }).fromTo(pieces, fromVars, toVars); };
    let scrollTrigger: ScrollTrigger | undefined;
    const hover = () => play();
    if (trigger === 'hover') {
      gsap.set(pieces, { opacity: 1, rotateX: 0, rotateY: 0 });
      root.addEventListener('mouseenter', hover);
    } else if (trigger === 'scroll') {
      gsap.set(pieces, fromVars);
      scrollTrigger = ScrollTrigger.create({ trigger: root, start: 'top 85%', once: true, onEnter: () => play() });
    } else play(trigger === 'loop');
    return () => { root.removeEventListener('mouseenter', hover); scrollTrigger?.kill(); stop(); };
  }, [config, duration, ease, safeCrease, stagger, text, trigger]);

  const rootStyle = {
    '--fold-text-font-size': typeof fontSize === 'number' ? `${fontSize}px` : fontSize,
    '--fold-text-font-weight': fontWeight,
    '--fold-text-color': color,
    ...style,
  } as CSSProperties;

  return <span ref={rootRef} className={`rb-fold-text ${className}`.trim()} style={rootStyle}>
    <span className="rb-sr-only">{text}</span><span className="rb-fold-visual" aria-hidden="true">{segments}</span>
  </span>;
}

