import type {GameResult} from '../games/types';
import {averageRounds,nextSeed,uuid,type Run} from './api';
export interface Draft {level:number;seed:number;rounds:GameResult[];id:string;currentResult?:GameResult}

const draftStores = ['sessionStorage', 'localStorage'] as const;

export function draftKeyPrefix(userId:string) {
 return 'btw.draft.' + userId + '.';
}

export function draftKey(userId:string, gameId:number) {
 return draftKeyPrefix(userId) + gameId;
}

export function readDraft(key:string):Draft|null {
 for (const store of draftStores) {
  try {
   const draft = JSON.parse(globalThis[store].getItem(key) ?? 'null');
   if (draft && Number.isInteger(draft.level) && draft.level >= 1 && draft.level <= 30
     && Number.isInteger(draft.seed) && Array.isArray(draft.rounds) && draft.rounds.length < 3
     && typeof draft.id === 'string') return draft;
  } catch {}
 }
 return null;
}

export function hasCompletedRounds(draft:Draft):boolean {
 return draft.rounds.length>0 || !!draft.currentResult;
}

export function loadDraft(key:string,level:number):Draft {
 const draft = readDraft(key);
 if (draft && (draft.level === level || hasCompletedRounds(draft))) return draft;
 return {level,seed:nextSeed(),rounds:[],id:uuid()};
}

export function saveDraft(key:string, draft:Draft):boolean {
 const value = JSON.stringify(draft);
 // Keep a tab-local copy for refresh and a shared backup for reopening the page.
 let savedInTab = false;
 try {
  sessionStorage.setItem(key, value);
  savedInTab = true;
 } catch {}
 try {
  localStorage.setItem(key, value);
 } catch {
  return savedInTab;
 }
 if (!savedInTab) {
  // A stale tab copy must not hide the newer shared backup.
  try { sessionStorage.removeItem(key); } catch {}
 }
 return true;
}

export function completedRun(draft:Draft,gameId:number):Run {
 if(draft.rounds.length!==2||!draft.currentResult)throw new Error('本局尚未完成');
 return {...averageRounds([...draft.rounds,draft.currentResult]),id:draft.id,gameId,level:draft.level,seed:draft.seed};
}
export function removeDraft(key:string,id:string) {
 for (const store of draftStores) {
  try {
   const storage = globalThis[store];
   if (JSON.parse(storage.getItem(key) ?? 'null')?.id === id) storage.removeItem(key);
  } catch {}
 }
}
