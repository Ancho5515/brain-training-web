import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GameResult } from './types';
export function seeded(seed:number):()=>number { let s=seed>>>0;return ()=>{s+=0x6D2B79F5;let t=Math.imul(s^(s>>>15),1|s);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;}; }
export function randInt(rng:()=>number,min:number,max:number){return Math.floor(rng()*(max-min+1))+min;}
export function shuffle<T>(items:readonly T[],rng:()=>number):T[]{const a=[...items];for(let i=a.length-1;i>0;i--){const j=randInt(rng,0,i);[a[i],a[j]]=[a[j],a[i]];}return a;}
export function useElapsed(started = true) {
  const start = useRef<number | null>(null);
  useLayoutEffect(() => {
    start.current = started ? performance.now() : null;
  }, [started]);
  return () => start.current === null ? 0 : Math.max(0, Math.round(performance.now() - start.current));
}
export function makeResult(accuracy:number,durationMs:number,metrics:GameResult['metrics']={}):GameResult {const a=Math.max(0,Math.min(1,Number.isFinite(accuracy)?accuracy:0));return {score:Math.round(a*100),accuracy:a,durationMs:Math.max(0,Math.round(durationMs)),metrics};}
export function RoundClock({ level, onExpire, baseMs = 210000, stepMs = 3000 }: {
  level: number; onExpire: () => void; baseMs?: number; stepMs?: number;
}) {
  const limit = Math.max(30000, baseMs - level * stepMs);
  const callback = useRef(onExpire);
  const [remaining, setRemaining] = useState(limit);
  callback.current = onExpire;
  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => {
      const left = Math.max(0, limit - (performance.now() - start));
      setRemaining(left);
      if (left === 0) {
        clearInterval(timer);
        callback.current();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [limit]);
  return <p className="muted" aria-label="本题剩余时间">本题限时 {Math.round(limit / 1000)} 秒 · 剩余 {Math.ceil(remaining / 1000)} 秒</p>;
}
export function GameFrame({title,instructions,children,footer}:{title:string;instructions:ReactNode;children:ReactNode;footer?:ReactNode}){return <section className="game-frame"><div className="game-instructions"><h2>{title}</h2><p>{instructions}</p></div><div className="game-scene">{children}</div>{footer&&<div className="game-footer">{footer}</div>}</section>;}
export function ChoiceButtons({options,onChoose,disabled=false}:{options:{id:string;label:ReactNode}[];onChoose:(id:string)=>void;disabled?:boolean}){return <div className="answer-grid">{options.map(o=><button className="choice" key={o.id} disabled={disabled} onClick={()=>onChoose(o.id)}>{o.label}</button>)}</div>;}
export const COLORS=['#167b68','#e3695d','#407fc0','#a57917','#8f63b3','#347c45'];
export function Glyph({shape,color='#167b68',size=50,rotation=0,striped=false,outline=false}:{shape:number;color?:string;size?:number;rotation?:number;striped?:boolean;outline?:boolean}){const id=useId().replace(/:/g,'');const forms=[<circle key="c" cx="30" cy="30" r="20"/>,<path key="t" d="M30 7L54 51H6Z"/>,<rect key="s" x="10" y="10" width="40" height="40" rx="3"/>,<path key="d" d="M30 4L56 30L30 56L4 30Z"/>,<path key="p" d="M23 8H37V23H52V37H37V52H23V37H8V23H23Z"/>,<path key="st" d="M30 5L37 22L55 23L41 35L46 54L30 43L14 54L19 35L5 23L23 22Z"/>,<path key="a" d="M8 23H33V10L55 30L33 50V37H8Z"/>];return <svg role="img" aria-label={['圆形','三角形','方形','菱形','十字','星形','箭头'][shape%7]} width={size} height={size} viewBox="0 0 60 60"><defs><pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke={color} strokeWidth="2"/></pattern></defs><g transform={'rotate('+rotation+' 30 30)'} fill={outline?'none':striped?'url(#'+id+')':color} stroke={color} strokeWidth={outline?3:1}>{forms[shape%7]}</g></svg>;}
