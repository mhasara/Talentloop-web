import { useGSAP } from '@gsap/react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText as GSAPSplitText } from 'gsap/SplitText';
import { useEffect, useRef, useState, type ElementType } from 'react';

gsap.registerPlugin(ScrollTrigger, GSAPSplitText, useGSAP);

type SplitTextProps = {
  text: string;
  className?: string;
  delay?: number;
  duration?: number;
  ease?: string;
  splitType?: 'chars' | 'words' | 'lines' | 'words, chars';
  from?: gsap.TweenVars;
  to?: gsap.TweenVars;
  threshold?: number;
  rootMargin?: string;
  textAlign?: 'left' | 'center' | 'right';
  tag?: ElementType;
  onLetterAnimationComplete?: () => void;
};

export function SplitText({
  text, className = '', delay = 50, duration = 1.25, ease = 'power3.out', splitType = 'chars',
  from = { opacity: 0, y: 40 }, to = { opacity: 1, y: 0 }, threshold = 0.1,
  rootMargin = '-100px', textAlign = 'center', tag: Tag = 'p', onLetterAnimationComplete,
}: SplitTextProps) {
  const ref = useRef<HTMLElement>(null);
  const callbackRef = useRef(onLetterAnimationComplete);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  useEffect(() => { callbackRef.current = onLetterAnimationComplete; }, [onLetterAnimationComplete]);
  useEffect(() => { void document.fonts.ready.then(() => setFontsLoaded(true)); }, []);

  useGSAP(() => {
    const element = ref.current;
    if (!element || !text || !fontsLoaded || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const margin = /^(-?\d+(?:\.\d+)?)(px|em|rem|%)?$/.exec(rootMargin);
    const marginValue = margin ? Number(margin[1]) : 0;
    const marginUnit = margin?.[2] || 'px';
    const sign = marginValue < 0 ? `-=${Math.abs(marginValue)}${marginUnit}` : marginValue > 0 ? `+=${marginValue}${marginUnit}` : '';
    let targets: Element[] = [];
    const split = new GSAPSplitText(element, {
      type: splitType,
      smartWrap: true,
      autoSplit: splitType === 'lines',
      linesClass: 'rb-split-line', wordsClass: 'rb-split-word', charsClass: 'rb-split-char',
      onSplit(instance) {
        targets = splitType.includes('chars') ? instance.chars : splitType.includes('words') ? instance.words : instance.lines;
        return gsap.fromTo(targets, { ...from }, {
          ...to, duration, ease, stagger: delay / 1000, force3D: true,
          scrollTrigger: { trigger: element, start: `top ${(1 - threshold) * 100}%${sign}`, once: true },
          onComplete: () => callbackRef.current?.(),
        });
      },
    });
    return () => { ScrollTrigger.getAll().filter(item => item.trigger === element).forEach(item => item.kill()); split.revert(); };
  }, { dependencies: [text, delay, duration, ease, splitType, JSON.stringify(from), JSON.stringify(to), threshold, rootMargin, fontsLoaded], scope: ref });

  return <Tag ref={ref} className={`rb-split-parent ${className}`.trim()} style={{ textAlign }}>{text}</Tag>;
}
