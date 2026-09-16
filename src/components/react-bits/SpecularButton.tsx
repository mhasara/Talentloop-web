import { Color, Mesh, Program, Renderer, Triangle } from 'ogl';
import { useEffect, useRef, type CSSProperties, type MouseEventHandler, type ReactNode } from 'react';

type SpecularButtonProps = {
  children?: ReactNode; size?: 'sm' | 'md' | 'lg'; radius?: number; tint?: string; tintOpacity?: number;
  blur?: number; textColor?: string; lineColor?: string; baseColor?: string; intensity?: number;
  shineSize?: number; shineFade?: number; thickness?: number; speed?: number; followMouse?: boolean;
  proximity?: number; autoAnimate?: boolean; disabled?: boolean; onClick?: MouseEventHandler<HTMLButtonElement>;
  className?: string; type?: 'button' | 'submit' | 'reset';
};
const vertex = `#version 300 es\nin vec2 position;void main(){gl_Position=vec4(position,0.,1.);}`;
const fragment = `#version 300 es
precision highp float;uniform vec2 uCenter;uniform vec2 uHalfSize;uniform float uRadius;uniform float uAngle;uniform vec3 uLineColor;uniform vec3 uBaseColor;uniform float uIntensity;uniform float uShineSize;uniform float uShineFade;uniform float uThickness;out vec4 fragColor;
float sd(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
void main(){vec2 p=gl_FragCoord.xy-uCenter;float d=sd(p,uHalfSize,uRadius);vec2 l=vec2(cos(uAngle),sin(uAngle));vec2 n=normalize(p/(uHalfSize*uHalfSize)+1e-6);float phi=acos(clamp(abs(dot(n,l)),0.,1.));float rim=1.-smoothstep(uShineSize-uShineFade,uShineSize+uShineFade,phi);float line=exp(-pow(d/(uThickness+1e-6),2.));float base=(1.-smoothstep(0.,1.5,abs(d)))*.42;float hi=line*rim*uIntensity;vec3 col=uBaseColor*base+uLineColor*hi;fragColor=vec4(col,clamp(base+hi,0.,1.));}`;

export function SpecularButton({ children = 'Get started', size = 'lg', radius = 16, tint = '#176b53', tintOpacity = 1, blur = 0, textColor = '#ffffff', lineColor = '#ffffff', baseColor = '#0b4334', intensity = 1, shineSize = 11, shineFade = 36, thickness = 1.2, speed = .35, followMouse = true, proximity = 250, autoAnimate = false, disabled = false, onClick, className = '', type = 'button' }: SpecularButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null), effectRef = useRef<HTMLSpanElement>(null);
  const propsRef = useRef({ radius, lineColor, baseColor, intensity, shineSize, shineFade, thickness, speed, followMouse, proximity, autoAnimate });
  useEffect(() => {
    propsRef.current = { radius, lineColor, baseColor, intensity, shineSize, shineFade, thickness, speed, followMouse, proximity, autoAnimate };
  }, [autoAnimate, baseColor, followMouse, intensity, lineColor, proximity, radius, shineFade, shineSize, speed, thickness]);
  useEffect(() => {
    const button = buttonRef.current, effect = effectRef.current;
    if (!button || !effect || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let renderer: Renderer;
    try { renderer = new Renderer({ alpha: true, premultipliedAlpha: true, antialias: true, dpr: Math.min(window.devicePixelRatio || 1, 2) }); } catch { return; }
    const gl = renderer.gl; gl.clearColor(0,0,0,0); const geometry = new Triangle(gl); if (geometry.attributes.uv) delete geometry.attributes.uv;
    const program = new Program(gl,{ vertex, fragment, uniforms: { uCenter:{value:[0,0]},uHalfSize:{value:[1,1]},uRadius:{value:0},uAngle:{value:2.4},uLineColor:{value:[1,1,1]},uBaseColor:{value:[.1,.25,.2]},uIntensity:{value:0},uShineSize:{value:.2},uShineFade:{value:.6},uThickness:{value:1} } });
    const scene = new Mesh(gl,{geometry,program}); effect.appendChild(gl.canvas); const dimensions={w:1,h:1};
    const resize=()=>{const rect=button.getBoundingClientRect();dimensions.w=rect.width;dimensions.h=rect.height;renderer.setSize(rect.width+40,rect.height+40);const dpr=Math.min(window.devicePixelRatio||1,2);program.uniforms.uCenter.value=[(20+rect.width/2)*dpr,(20+rect.height/2)*dpr];program.uniforms.uHalfSize.value=[rect.width/2*dpr,rect.height/2*dpr];};
    const observer=new ResizeObserver(resize);observer.observe(button);resize();let pointerAngle:number|null=null,near=0;
    const pointer=(event:PointerEvent)=>{const rect=button.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,dx=Math.max(rect.left-event.clientX,0,event.clientX-rect.right),dy=Math.max(rect.top-event.clientY,0,event.clientY-rect.bottom),distance=Math.hypot(dx,dy);pointerAngle=Math.atan2(cy-event.clientY,event.clientX-cx);const value=Math.max(0,1-distance/Math.max(propsRef.current.proximity,1));near=value*value*(3-2*value);};window.addEventListener('pointermove',pointer,{passive:true});
    let frame=0,last=performance.now(),angle=2.4,idle=2.4,bright=0;const line=new Color(),base=new Color();
    const update=(now:number)=>{frame=requestAnimationFrame(update);const dt=Math.min((now-last)/1000,.05);last=now;const p=propsRef.current;idle+=p.speed*dt;const target=p.followMouse&&pointerAngle!==null?pointerAngle:idle;angle+=(((target-angle+Math.PI*3)%(Math.PI*2))-Math.PI)*(1-Math.exp(-dt*7));bright+=((p.autoAnimate?1:near)-bright)*(1-Math.exp(-dt*8));line.set(p.lineColor);base.set(p.baseColor);const dpr=Math.min(window.devicePixelRatio||1,2);program.uniforms.uAngle.value=angle;program.uniforms.uRadius.value=Math.min(p.radius,Math.min(dimensions.w,dimensions.h)/2)*dpr;program.uniforms.uLineColor.value=[line.r,line.g,line.b];program.uniforms.uBaseColor.value=[base.r,base.g,base.b];program.uniforms.uIntensity.value=p.intensity*bright;program.uniforms.uShineSize.value=p.shineSize*Math.PI/180;program.uniforms.uShineFade.value=p.shineFade*Math.PI/180;program.uniforms.uThickness.value=p.thickness*dpr;renderer.render({scene});};frame=requestAnimationFrame(update);
    return()=>{cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('pointermove',pointer);if(gl.canvas.parentNode===effect)effect.removeChild(gl.canvas);gl.getExtension('WEBGL_lose_context')?.loseContext();};
  },[]);
  return <button ref={buttonRef} type={type} disabled={disabled} onClick={onClick} data-size={size} className={`rb-specular-button ${className}`.trim()} style={{ '--sb-radius': `${radius}px`, '--sb-tint': tint, '--sb-opacity': tintOpacity, '--sb-blur': `${blur}px`, '--sb-text': textColor } as CSSProperties}><span ref={effectRef} className="rb-specular-effect" aria-hidden="true" /><span className="rb-specular-label">{children}</span></button>;
}
