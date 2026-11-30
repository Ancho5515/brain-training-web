import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {completedRun,loadDraft,readDraft,removeDraft,saveDraft,type Draft} from './draft';
import {enqueue,pendingRuns,removePending} from './api';
const round=(score:number)=>({score,accuracy:score/100,durationMs:1000,metrics:{hits:score}});
function memoryStorage() {
 const data = new Map<string,string>();
 return {
  get length(){return data.size;},
  key:(index:number)=>[...data.keys()][index]??null,
  getItem:(key:string)=>data.get(key)??null,
  setItem:(key:string,value:string)=>data.set(key,value),
  removeItem:(key:string)=>data.delete(key),
 };
}
beforeEach(()=>{
 vi.stubGlobal('localStorage',memoryStorage());
 vi.stubGlobal('sessionStorage',memoryStorage());
});
afterEach(()=>vi.unstubAllGlobals());
it('restores the final round after refresh and derives the same three-round result as the saved record',()=>{const draft:Draft={id:'run-a',level:10,seed:5,rounds:[round(0),round(0)],currentResult:round(100)};localStorage.setItem('owner.game',JSON.stringify(draft));const recovered=loadDraft('owner.game',10);const run=completedRun(recovered,1);expect(recovered.currentResult?.score).toBe(100);expect(run.score).toBe(33);expect(run.accuracy).toBeCloseTo(1/3);expect(run.durationMs).toBe(3000);});
it('keeps queued completed runs bound to their original owner and deduplicates retries',()=>{const draft:Draft={id:'run-a',level:1,seed:1,rounds:[round(20),round(40)],currentResult:round(60)};const run=completedRun(draft,7);enqueue('alice',run);enqueue('alice',run);expect(pendingRuns('alice')).toEqual([run]);expect(pendingRuns('bob')).toEqual([]);removePending('bob',run.id);expect(pendingRuns('alice')).toHaveLength(1);removePending('alice',run.id);expect(pendingRuns('alice')).toEqual([]);});
it('a late saved response cannot remove a new draft',()=>{localStorage.setItem('owner.game',JSON.stringify({id:'new-run'}));removeDraft('owner.game','old-run');expect(localStorage.getItem('owner.game')).not.toBeNull();removeDraft('owner.game','new-run');expect(localStorage.getItem('owner.game')).toBeNull();});
it('prefers this tab’s progress over another tab’s backup and removes only the matching draft',()=>{
 const mine:Draft={id:'first',level:5,seed:2,rounds:[round(90)]};
 const other:Draft={id:'second',level:8,seed:3,rounds:[]};
 expect(saveDraft('owner.game',mine)).toBe(true);
 localStorage.setItem('owner.game',JSON.stringify(other));
 expect(readDraft('owner.game')).toEqual(mine);
 removeDraft('owner.game',mine.id);
 expect(readDraft('owner.game')).toEqual(other);
});
it('retains legacy queued records and can remove them separately from newly queued runs',()=>{
 const draft:Draft={id:'legacy',level:1,seed:1,rounds:[round(20),round(40)],currentResult:round(60)};
 const legacy=completedRun(draft,7);
 const newer={...legacy,id:'newer'};
 localStorage.setItem('btw.pending.alice',JSON.stringify([legacy]));
 enqueue('alice',newer);
 expect(localStorage.getItem('btw.pending.alice')).toBe(JSON.stringify([legacy]));
 expect(pendingRuns('alice')).toEqual([legacy,newer]);
 removePending('alice',legacy.id);
 expect(pendingRuns('alice')).toEqual([newer]);
});
