import {useCallback,useEffect,useRef,useState} from 'react';
import {ApiError,flushPending,isPendingStorageKey,isTemporarySaveError,needsSessionRefresh,pendingRuns,type Bootstrap} from './api';

const emptyState = {userId:'', remaining:0, busy:false, message:''};

export function usePendingSync(session:Bootstrap|null, onSaved:()=>void) {
 const userId = session?.user?.id;
 const csrf = session?.csrfToken;
 const [state,setState] = useState(emptyState);
 const syncNow = useRef<(() => void)|null>(null);
 const retry = useCallback(() => syncNow.current?.(), []);

 useEffect(() => {
  if (!userId || !csrf) return;
  let stopped = false;
  let busy = false;
  let timer:number|undefined;
  let delay = 2000;

  const clearScheduled = () => {
   window.clearTimeout(timer);
   timer = undefined;
  };
  const schedule = (wait:number) => {
   timer = window.setTimeout(() => {
    timer = undefined;
    void sync();
   }, wait);
  };
  const sync = async () => {
   if (stopped || busy) return;
   const remaining = pendingRuns(userId).length;
   setState({userId, remaining, busy:remaining > 0, message:''});
   if (!remaining) return;

   busy = true;
   const {saved,error} = await flushPending(userId,csrf);
   busy = false;
   if (stopped) return;
   if (saved) onSaved();

   const count = pendingRuns(userId).length;
   const retryLater = count > 0 && (error === undefined || isTemporarySaveError(error));
   const message = count === 0 ? '' : needsSessionRefresh(error)
    ? '请重新登录本账号以补存。'
    : retryLater ? '将在主机可用时自动重试。' : (error as Error).message;
   setState({userId, remaining:count, busy:false, message});

   if (retryLater) {
    const wait = Math.max(delay, error instanceof ApiError ? error.retryAfterMs ?? 0 : 0);
    schedule(wait);
    delay = Math.min(delay * 2, 30000);
   }
  };

  const queueChanged = (event:StorageEvent) => {
   if (event.key !== null && !isPendingStorageKey(userId,event.key)) return;
   const remaining = pendingRuns(userId).length;
   setState(previous => ({
    userId, remaining, busy,
    message:remaining > 0 && previous.userId === userId ? previous.message : '',
   }));
   if (event.key !== null && event.newValue === null) onSaved();
   if (remaining === 0) clearScheduled();
   // Give the originating tab time to finish its save before taking over the queue.
   else if (!busy && timer === undefined) schedule(delay);
  };
  window.addEventListener('storage',queueChanged);
  syncNow.current = () => {
   clearScheduled();
   delay = 2000;
   void sync();
  };
  syncNow.current();
  return () => {
   stopped = true;
   syncNow.current = null;
   window.removeEventListener('storage',queueChanged);
   clearScheduled();
  };
 }, [userId,csrf,onSaved]);

 const {remaining,busy,message} = state.userId === userId ? state : emptyState;
 return {remaining,busy,message,retry};
}
