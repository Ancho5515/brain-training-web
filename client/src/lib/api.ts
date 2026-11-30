import type {GameResult} from '../games/types';
export interface Account {id:string;displayName:string}
export interface Device {id:string;name:string;firstSeenUtc:string;lastSeenUtc:string}
export interface Bootstrap {device:Device;accounts:Account[];user:Account|null;csrfToken:string;isHost:boolean;version:string}
export interface Run extends GameResult {id:string;gameId:number;level:number;seed:number;completedAtUtc?:string}
export interface Progress {gameId:number;lastLevel:number;highestLevel:number;bestScore:number;plays:number;lastPlayedAtUtc:string}
export interface Records {records:Run[];progress:Progress[]}
export interface HostDevice extends Device {userAgent:string;lastIp:string;accountCount:number}
export class ApiError extends Error {
 constructor(message:string, readonly status:number, readonly code?:string, readonly retryAfterMs?:number) {
  super(message);
 }
}
export async function api<T>(path:string,method='GET',body?:unknown,csrf?:string):Promise<T>{
 const response=await fetch('/api'+path,{method,credentials:'same-origin',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-TOKEN':csrf}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 if(!response.ok) {
  let message=response.status===401?'账号或密码不正确，或登录已失效':response.status===429?'尝试较频繁，请稍等后重试':'请求失败，请稍后重试';
  let code:string|undefined;
  try{const d=await response.json();message=d.error??d.detail??d.title??message;code=d.code;}catch{}
  const retryAfter = Number(response.headers.get('Retry-After'));
  throw new ApiError(message,response.status,code,Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined);
 }
 const text=await response.text();return text?JSON.parse(text) as T:undefined as T;
}
export function uuid(){const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const s=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);}
export function nextSeed(){return crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff;}
export function averageRounds(rounds:GameResult[]):GameResult {if(!rounds.length)throw new Error('没有可保存的回合');return {score:Math.round(rounds.reduce((s,x)=>s+x.score,0)/rounds.length),accuracy:rounds.reduce((s,x)=>s+x.accuracy,0)/rounds.length,durationMs:rounds.reduce((s,x)=>s+x.durationMs,0),metrics:{roundCount:rounds.length,roundScores:rounds.map(x=>Math.round(x.score)).join(','),...Object.fromEntries(rounds.flatMap((r,i)=>Object.entries(r.metrics).map(([k,v])=>['round'+(i+1)+'.'+k,v])))}};}

export function needsSessionRefresh(error:unknown) {
 return error instanceof ApiError && (error.status === 401 || error.code === 'csrf_required' || error.code === 'session_changed');
}

export function isTemporarySaveError(error:unknown) {
 return !(error instanceof ApiError) || error.status === 429 || error.status >= 500;
}

const pendingKey = (userId:string) => 'btw.pending.' + userId;

export function isPendingStorageKey(userId:string,key:string) {
 const base = pendingKey(userId);
 return key === base || key.startsWith(base + '.');
}

function readPendingValue(key:string) {
 try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}

function legacyPendingRuns(userId:string):Run[] {
 const raw = readPendingValue(pendingKey(userId));
 return Array.isArray(raw) ? raw.filter(run => typeof run?.id === 'string') : [];
}

export function pendingRuns(userId:string):Run[] {
 const runs = new Map(legacyPendingRuns(userId).map(run => [run.id, run]));
 const prefix = pendingKey(userId) + '.';
 try {
  for (let index = 0; index < localStorage.length; index++) {
   const key = localStorage.key(index);
   if (!key?.startsWith(prefix)) continue;
   const run = readPendingValue(key);
   if (run?.id === key.slice(prefix.length)) runs.set(run.id, run);
  }
 } catch {}
 return [...runs.values()];
}

export function enqueue(userId:string,run:Run) {
 // Separate keys prevent concurrent saves from overwriting the queue in another tab.
 localStorage.setItem(pendingKey(userId) + '.' + run.id, JSON.stringify(run));
}

export function removePending(userId:string,id:string) {
 const key = pendingKey(userId);
 localStorage.removeItem(key + '.' + id);
 const legacy = legacyPendingRuns(userId);
 const remaining = legacy.filter(run => run.id !== id);
 if (remaining.length === legacy.length) return;
 if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining));
 else localStorage.removeItem(key);
}

type FlushResult = {saved:number; error?:unknown};
let activeFlush:{userId:string;csrf:string;result:Promise<FlushResult>}|undefined;

export function flushPending(userId:string,csrf:string):Promise<FlushResult> {
 if (activeFlush?.userId === userId && activeFlush.csrf === csrf) return activeFlush.result;
 const result = (async ():Promise<FlushResult> => {
  let saved = 0;
  let error:unknown;
  for (const run of pendingRuns(userId)) {
   try {
    await api('/records','POST',run,csrf);
    removePending(userId,run.id);
    saved++;
   } catch (cause) {
    error = cause;
    // A rejected record can stay in the queue without blocking other records.
    if (!(cause instanceof ApiError) || cause.status !== 400 || needsSessionRefresh(cause)) break;
   }
  }
  return {saved,error};
 })().finally(() => {
  if (activeFlush?.result === result) activeFlush = undefined;
 });
 activeFlush = {userId,csrf,result};
 return result;
}
