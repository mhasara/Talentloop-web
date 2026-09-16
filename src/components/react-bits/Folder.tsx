import { useState, type CSSProperties, type ReactNode } from 'react';

type FolderProps = { color?: string; size?: number; items?: ReactNode[]; className?: string };
const darken = (hex: string, amount: number) => {
  const value = hex.replace('#', '');
  const expanded = value.length === 3 ? value.split('').map(char => char + char).join('') : value;
  const number = Number.parseInt(expanded.slice(0, 6), 16);
  const channel = (shift: number) => Math.max(0, Math.floor(((number >> shift) & 255) * (1 - amount)));
  return `#${((1 << 24) + (channel(16) << 16) + (channel(8) << 8) + channel(0)).toString(16).slice(1)}`;
};

export function Folder({ color = '#7259d6', size = 1, items = [], className = '' }: FolderProps) {
  const [open, setOpen] = useState(false);
  const [offsets, setOffsets] = useState([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]);
  const papers = [...items.slice(0, 3), null, null, null].slice(0, 3);
  const transforms = ['translate(-104%,-72%) rotate(-11deg)', 'translate(8%,-72%) rotate(10deg)', 'translate(-50%,-105%) rotate(2deg)'];
  const style = { '--folder-color': color, '--folder-back': darken(color, .09), transform: `scale(${size})` } as CSSProperties;
  const toggle = () => { setOpen(value => !value); if (open) setOffsets(offsets.map(() => ({ x: 0, y: 0 }))); };
  return <div className={`rb-folder-scale ${className}`.trim()} style={style}>
    <div className={`rb-folder ${open ? 'is-open' : ''}`} role="button" tabIndex={0} aria-expanded={open} aria-label={open ? 'Close application folder' : 'Open application folder'} onClick={toggle} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } }}>
      <div className="rb-folder-back"><span />
        {papers.map((item, index) => <div key={index} className={`rb-folder-paper rb-folder-paper-${index + 1}`} onPointerMove={event => { if (!open) return; const rect = event.currentTarget.getBoundingClientRect(); setOffsets(current => current.map((entry, itemIndex) => itemIndex === index ? { x: (event.clientX - rect.left - rect.width / 2) * .1, y: (event.clientY - rect.top - rect.height / 2) * .1 } : entry)); }} onPointerLeave={() => setOffsets(current => current.map((entry, itemIndex) => itemIndex === index ? { x: 0, y: 0 } : entry))} style={open ? { transform: `${transforms[index]} translate(${offsets[index].x}px,${offsets[index].y}px)` } : undefined}>{item}</div>)}
        <div className="rb-folder-front rb-folder-front-a" /><div className="rb-folder-front rb-folder-front-b" />
      </div>
    </div>
  </div>;
}

