import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type FormEvent,type MouseEvent} from 'react';
import {games,categories,filterGames} from './lib/catalog';
import {api,ApiError,needsSessionRefresh,type Bootstrap,type Records,type HostDevice,type Account} from './lib/api';
import {draftKey,draftKeyPrefix,readDraft} from './lib/draft';
import {usePendingSync} from './lib/usePendingSync';
import GameHost,{focusGameHeading} from './GameHost';
import GamePreview from './GamePreview';
type View = 'games' | 'records' | 'device';

function readRoute() {
 const hash = location.hash;
 const view: View = hash === '#/records' ? 'records' : hash === '#/device' ? 'device' : 'games';
 const match = hash.match(/^#\/game\/(\d+)(?:\?level=(\d+))?/);
 const game = match ? {id:Number(match[1]),level:Math.max(1,Math.min(30,Number(match[2]??1)))} : null;
 return {view,game};
}

export default function App(){
 const [session,setSession]=useState<Bootstrap|null>(null),[error,setError]=useState(''),[authOpen,setAuthOpen]=useState(false),[authMode,setAuthMode]=useState<'login'|'register'>('login'),[revision,setRevision]=useState(0);
 const [{view,game:route},setRoute]=useState(readRoute);
 const [recordResult,setRecordResult]=useState<{accountId:string;records:Records|null;error:string}|null>(null);
 const catalogScroll=useRef<number|null>(history.state?.catalogScroll??null);
 const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[age,setAge]=useState(99),[noNumbers,setNoNumbers]=useState(false);
 const [,setDraftRevision]=useState(0);
 useEffect(()=>{
  const userId=session?.user?.id;
  if(!userId) return;
  const prefix=draftKeyPrefix(userId);
  const changed=(event:StorageEvent)=>{
   if(event.key===null || event.key.startsWith(prefix)) setDraftRevision(revision=>revision+1);
  };
  window.addEventListener('storage',changed);
  return ()=>window.removeEventListener('storage',changed);
 },[session?.user?.id]);
 const refreshRecords=useCallback(()=>setRevision(x=>x+1),[]);
 const pendingSync=usePendingSync(session,refreshRecords);
 const reload=useCallback(async(refreshProgress=true)=>{
  try{
   const current=await api<Bootstrap>('/bootstrap');
   setSession(current);
   setError('');
   if(current.user&&refreshProgress) refreshRecords();
   return current;
  }catch(error){
   setError((error as Error).message);
   throw error;
  }
 },[refreshRecords]);
 useEffect(()=>{
  void reload().catch(()=>{});
  const hash=()=>{
   const scroll=history.state?.catalogScroll;
   if(typeof scroll==='number') catalogScroll.current=scroll;
   const current=readRoute();
   setRoute(current);
   if(current.view==='records') refreshRecords();
  };
  const online=()=>{void reload().catch(()=>{});};
  addEventListener('hashchange',hash);
  addEventListener('online',online);
  return()=>{removeEventListener('hashchange',hash);removeEventListener('online',online);};
 },[reload,refreshRecords]);
 useEffect(()=>{
  let cancelled=false;
  const userId=session?.user?.id;
  setRecordResult(null);
  if(userId)api<Records>('/records?accountId='+userId).then(records=>{
   if(!cancelled) setRecordResult({accountId:userId,records,error:''});
  }).catch(async (error:unknown)=>{
   if(cancelled) return;
   if(needsSessionRefresh(error)){
    try{
     const latest=await reload(false);
     if(latest.user?.id!==userId) return;
    }catch(cause){error=cause;}
   }
   if(!cancelled){
    const message=error instanceof ApiError?error.message:'暂时无法连接训练主机，请稍后重试。';
    setRecordResult({accountId:userId,records:null,error:message});
   }
  });
  return ()=>{cancelled=true;};
 },[session?.user?.id,revision,reload]);
 const matching=useMemo(()=>filterGames({query,ageMax:age,noNumbers}),[query,age,noNumbers]);
 const visible=category?matching.filter(game=>game.category===category):matching;
 const currentRecords=recordResult?.accountId===session?.user?.id?recordResult:null;
 const progress=currentRecords?.records?.progress??[];
 const chosen=route?games.find(g=>g.id===route.id):null;
 const connected=session!==null;
 useLayoutEffect(()=>{
  if(!connected || chosen) return;
  if(view==='games' && catalogScroll.current===null && location.hash==='#game-library'){
   document.getElementById('game-library')?.scrollIntoView();
   return;
  }
  window.scrollTo(0,view==='games'?(catalogScroll.current??0):0);
 },[connected,chosen,view]);
 function navigate(hash:string){
  if(location.hash===hash) return;
  if(connected && view==='games' && !chosen){
   catalogScroll.current=window.scrollY;
   history.replaceState({...history.state,catalogScroll:catalogScroll.current},'');
  }
  history.pushState({catalogScroll:catalogScroll.current},'',location.pathname+location.search+hash);
  setRoute(readRoute());
 }
 function openGame(event:MouseEvent<HTMLAnchorElement>){
  if(event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(event.currentTarget.hash);
 }
 function nav(v:View){
  navigate(v==='games'?'':'#/'+v);
  if(v==='records'){
   refreshRecords();
   if(pendingSync.remaining===0) pendingSync.retry();
  }
 }
 function signIn(mode:'login'|'register'='login'){setAuthMode(session?.accounts.length?mode:'register');setAuthOpen(true);}
 const closeAuth=useCallback(()=>setAuthOpen(false),[]);
 const accountEntry=useRef<HTMLButtonElement>(null);
 const focusAccountEntry=useCallback(()=>accountEntry.current?.focus({preventScroll:true}),[]);
 async function logout(){if(!session)return;try{await api('/logout','POST',{},session.csrfToken);setRecordResult(null);await reload();nav('games');}catch(e){setError((e as Error).message);}}
 return <><header className="site-header"><div className="header-inner"><a className="brand" href="#" onClick={e=>{e.preventDefault();nav('games');}}><span className="brand-mark">◈</span><span>思维游乐场<small>BRAIN TRAINING WEB</small></span></a><nav aria-label="主导航"><button className={view==='games'?'nav-active':''} onClick={()=>nav('games')}>全部游戏</button><button className={view==='records'?'nav-active':''} onClick={()=>{nav('records');if(!session?.user)signIn();}}>训练记录</button><button className={view==='device'?'nav-active':''} onClick={()=>nav('device')}>我的设备</button></nav><button ref={accountEntry} className="account-button" onClick={()=>signIn()}><span className="avatar">{session?.user?.displayName.slice(0,1)??'○'}</span><span>{session?.user?.displayName??'选择账号'}</span></button></div></header>
 {error&&<div className="global-error" role="alert">{error} <button onClick={()=>void reload().catch(()=>{})}>重新连接</button></div>}
 {!session?<main className="page"><section className="panel centered"><div className="loader"/><h1>正在连接训练主机</h1><p>账号与训练记录由你的局域网主机保存。</p></section></main>:chosen&&session.user?<GameHost key={chosen.id+session.user.id} game={chosen} session={session} initialLevel={route!.level} onBack={()=>nav('games')} onRefresh={reload} onSaved={refreshRecords} onQueued={pendingSync.retry}/>:chosen?<main className="page"><section className="panel centered"><span className="big-icon">{chosen.icon}</span><h1 ref={focusGameHeading} tabIndex={-1}>{chosen.name}</h1><p>{chosen.summary}</p><p>{chosen.ageLabel} · {chosen.numberBasics}</p><button className="primary" onClick={()=>signIn()}>选择账号开始练习</button><button className="text-button" onClick={()=>nav('games')}>返回目录</button></section></main>:view==='records'?<main className="page">
  <div className="section-heading"><div><span className="eyebrow">YOUR PRACTICE</span><h1>一点一点，看见进步</h1><p>同一款游戏、同一级难度，和过去的自己比较。</p></div>{session.user&&<a className="secondary button" href={'/api/records/export?accountId='+session.user.id} download>导出我的记录 ↓</a>}</div>
  {!session.user?<section className="panel centered"><h2>先选择一个账号</h2><p>每个账号的练习进度独立保存。</p><button className="primary" onClick={()=>signIn()}>选择账号</button></section>:
   <RecordsPanel records={currentRecords?.records??null} error={currentRecords?.error??''} pending={pendingSync} onBrowse={()=>nav('games')} onRetry={refreshRecords}/>}
 </main>:view==='device'?<main className="page"><DevicePanel session={session} reload={reload} onRegister={()=>signIn('register')} onLogout={logout}/></main>:<main className="page"><section className="hero"><div className="hero-copy"><span className="eyebrow"><i/> 每天一点，专注当下</span><h1>给大脑一个<br/><em>有趣的小挑战。</em></h1><p>40 款小游戏，练习观察、记忆与思考。<br/>从适合自己的难度开始，慢慢积累进步。</p><a className="primary button" href="#game-library">找一款开始 <span>↗</span></a><div className="hero-facts"><span><strong>40</strong> 款小游戏</span><span><strong>6</strong> 个练习方向</span><span><strong>30</strong> 级难度</span></div></div><div className="hero-art" aria-hidden="true"><span className="orbit orbit-one"/><span className="orbit orbit-two"/><div className="art-card art-grid"><span/><span/><span/><span/><span/><span/><span/><span/><span/></div><div className="art-card art-shapes"><i>▲</i><i>●</i><i>◆</i><i>★</i></div><div className="art-pill">发现 · 记住 · 再试一次</div><div className="art-star">✳</div><div className="art-dot"/></div></section>
 <section className="device-strip"><div><span className="device-dot"/><strong>{session.device.name}</strong><span>本设备 {session.accounts.length} 个账号</span></div><button className="text-button" onClick={()=>signIn(session.accounts.length?'login':'register')}>{session.user?'切换练习账号 →':'选择 / 创建账号 →'}</button></section>
 <section id="game-library" className="library">
  <div className="section-heading">
   <div><span className="eyebrow">PICK YOUR CHALLENGE</span><h2>今天，想练什么？</h2><p>年龄是理解规则的起步建议，成人也可以选择任意游戏进阶。</p></div>
   <span className="count-label" role="status">{visible.length} 款游戏</span>
  </div>
  <div className="filters">
   <label className="search"><span>⌕</span><input aria-label="搜索游戏" placeholder="搜索游戏或练习方向" value={query} onChange={e=>setQuery(e.target.value)}/></label>
   <label className="age-filter">适合 <select aria-label="建议年龄筛选" value={age} onChange={e=>setAge(Number(e.target.value))}><option value={99}>全部年龄</option><option value={6}>4–6 岁</option><option value={9}>7–9 岁</option><option value={12}>10–12 岁</option><option value={18}>13 岁以上 / 成人</option></select></label>
   <label className="checkbox-filter"><input type="checkbox" checked={noNumbers} onChange={e=>setNoNumbers(e.target.checked)}/>无需已学数字</label>
  </div>
  <div className="category-tabs" aria-label="游戏类别">
   <button className={!category?'selected':''} aria-pressed={!category} onClick={()=>setCategory('')}>全部 <small>{matching.length}</small></button>
   {categories.map(c=><button key={c} className={category===c?'selected':''} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c} <small>{matching.filter(g=>g.category===c).length}</small></button>)}
  </div>
  <div className="game-cards">
   {visible.map(g=>{
    const p=progress.find(x=>x.gameId===g.id);
    const draft=session.user?readDraft(draftKey(session.user.id,g.id)):null;
    const action=draft?.rounds.length===2&&draft.currentResult?'继续结算':draft||p?'继续练习':'开始练习';
    return <article className={'game-card tone-'+categories.indexOf(g.category)} key={g.id} data-game-id={g.id}>
      <a className="card-link" href={'#/game/'+g.id+'?level='+(draft?.level??p?.lastLevel??1)} onClick={openGame} aria-label={action+' '+g.name}>
      <div className="card-visual"><GamePreview gameId={g.id}/></div>
      <div className="card-body">
       <div className="card-title"><h3>{g.name}</h3><span className="card-category">{g.category}</span></div>
       <p className="card-summary">{g.summary}</p>
       <div className="prerequisites"><span>{g.ageLabel}</span><span className={g.needsNumbers?'numeric':'no-numbers'}>{g.numberBasics}</span></div>
       <p className="literacy">{g.literacy}</p>
       <div className="card-bottom">
        <span>{draft?'草稿 · 第 '+draft.level+' 级 · 第 '+(draft.rounds.length+1)+' 回合':p?'已练 '+p.plays+' 局 · 上次第 '+p.lastLevel+' 级':'1–30 级'}</span>
        <strong>{action} <span aria-hidden="true">↗</span></strong>
       </div>
      </div>
     </a>
    </article>;
   })}
  </div>
  {!visible.length&&<div className="panel centered"><h3>换个条件试试</h3><p>试着清空搜索词，或查看其他年龄与类别。</p><button className="secondary" onClick={()=>{setQuery('');setCategory('');setAge(99);setNoNumbers(false);}}>显示全部游戏</button></div>}
 </section>
 <section className="quiet-note"><span>✦</span><div><h3>让练习轻松一点</h3><p>建议年龄按规则理解与操作要求估计，作为选游戏的参考。孩子可由家人读题协助；感到疲劳时休息一下。</p></div></section></main>}
 <footer className="site-footer"><span>◈ 思维游乐场</span><p>记录保存在你的部署主机 · 短时断线暂存在本浏览器</p><small>局域网版 {session?.version??''}</small></footer>
 {authOpen&&session&&<AccountDialog session={session} mode={authMode} setMode={setAuthMode} onClose={closeAuth} onFocusFallback={focusAccountEntry} onDone={async()=>{await reload();closeAuth();}}/>}</>;
}
function AccountDialog({session,mode,setMode,onClose,onFocusFallback,onDone}:{session:Bootstrap;mode:'login'|'register';setMode:(m:'login'|'register')=>void;onClose:()=>void;onFocusFallback:()=>void;onDone:()=>Promise<void>}){
 const [selected,setSelected]=useState(session.user?.id??session.accounts[0]?.id??''),[name,setName]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const dialogRef=useRef<HTMLElement>(null);
 useEffect(()=>{
  const dialog=dialogRef.current!;
  const opener=document.activeElement;
  dialog.querySelector('input')?.focus({preventScroll:true});
  function handleKey(e:KeyboardEvent){
   if(e.key==='Escape'){
    e.preventDefault();
    onClose();
    return;
   }
   if(e.key!=='Tab') return;
   const controls=dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)');
   const first=controls[0], last=controls[controls.length-1], current=document.activeElement;
   if(!dialog.contains(current) || current===(e.shiftKey?first:last)){
    e.preventDefault();
    (e.shiftKey?last:first).focus();
   }
  }
  document.addEventListener('keydown',handleKey);
  return ()=>{
   document.removeEventListener('keydown',handleKey);
   if(opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll:true});
   else if(document.activeElement===document.body) onFocusFallback();
  };
 },[onClose,onFocusFallback]);
 async function submit(e:FormEvent){e.preventDefault();setError('');setBusy(true);try{let id=selected;if(mode==='register'){const a=await api<Account>('/accounts','POST',{displayName:name.trim(),password},session.csrfToken);id=a.id;}await api('/login','POST',{accountId:id,password},session.csrfToken);await onDone();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><section ref={dialogRef} className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="close-button" onClick={onClose} aria-label="关闭账号窗口">×</button><span className="eyebrow">YOUR OWN LITTLE SPACE</span><h2 id="auth-title">{mode==='login'?'今天，用哪个账号？':'创建一个练习账号'}</h2><p className="muted">当前设备：{session.device.name}</p><div className="mode-tabs"><button className={mode==='login'?'selected':''} onClick={()=>{setMode('login');setPassword('');setError('');}}>选择账号</button><button className={mode==='register'?'selected':''} onClick={()=>{setMode('register');setPassword('');setError('');}}>创建新账号</button></div><form onSubmit={submit}>{mode==='login'?session.accounts.length?<div className="account-list">{session.accounts.map(a=><button type="button" key={a.id} aria-pressed={selected===a.id} className={selected===a.id?'selected':''} onClick={()=>{setSelected(a.id);setPassword('');}}><span className="avatar">{a.displayName[0]}</span>{a.displayName}<span>{selected===a.id?'✓':''}</span></button>)}</div>:<p className="notice">这台设备还没有账号，先创建一个吧。</p>:<label className="form-label">账号名称<input className="field" aria-label="账号名称" autoComplete="username" maxLength={32} minLength={1} required value={name} onChange={e=>setName(e.target.value)} placeholder="例如：Ancho、小朋友"/></label>}<label className="form-label">密码<input className="field" aria-label="密码" type="password" autoComplete={mode==='login'?'current-password':'new-password'} required minLength={mode==='register'?8:1} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)} placeholder={mode==='register'?'至少 8 位':'输入这个账号的密码'}/></label>{error&&<p role="alert" className="notice error">{error}</p>}<button className="primary full-width" disabled={busy||(mode==='login'&&!selected)}>{busy?'请稍候…':mode==='login'?'登录，开始练习':'创建并登录'}</button></form><p className="auth-footnote">只显示本设备创建的账号。每个账号的进度独立保存。</p></section></div>;
}
function RecordsPanel({records,error,pending,onBrowse,onRetry}:{records:Records|null;error:string;pending:ReturnType<typeof usePendingSync>;onBrowse:()=>void;onRetry:()=>void}){
 return <>
  {pending.remaining>0&&<section className="notice pending-notice" aria-label="训练同步">
   <div role="status"><strong>待同步 {pending.remaining} 局</strong>{pending.message&&<div>{pending.message}</div>}</div>
   <button className="secondary" disabled={pending.busy} onClick={pending.retry}>{pending.busy?'正在同步…':'立即同步'}</button>
  </section>}
   {!records?error?<section className="panel centered">
    <h2>训练记录读取失败</h2><p role="alert">{error}</p>
    <button className="primary" onClick={onRetry}>重试读取</button>
   </section>:<div className="panel centered" role="status">正在读取训练记录…</div>:<>
   <div className="stats-row">
     <div><strong>{records.records.length}</strong><span>累计完成局数</span></div>
    <div><strong>{records.progress.length}</strong><span>尝试过的游戏</span></div>
     <div><strong>{Math.round(records.records.reduce((s,r)=>s+r.durationMs,0)/60000)}</strong><span>累计练习分钟</span></div>
   </div>
   {!records.records.length?<section className="panel centered">
    <h2>从第一局开始</h2><p>完成一局后，这里会留下你的练习足迹。</p>
    <button className="primary button" onClick={onBrowse}>去挑一款游戏</button>
   </section>:<div className="records-list">{records.records.map(r=><article key={r.id} className="record-row">
    <span className="record-icon">{games.find(g=>g.id===r.gameId)?.icon}</span>
    <div><h3>{games.find(g=>g.id===r.gameId)?.name??'练习'}</h3><p>第 {r.level} 级 · {new Date(r.completedAtUtc??Date.now()).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</p></div>
    <strong>{r.score.toFixed(0)}<small> 分</small></strong><span>正确率 {Math.round(r.accuracy*100)}%</span>
   </article>)}</div>}
  </>}
 </>;
}
function DevicePanel({session,reload,onRegister,onLogout}:{session:Bootstrap;reload:()=>Promise<Bootstrap>;onRegister:()=>void;onLogout:()=>Promise<void>}){
 const [name,setName]=useState(session.device.name),[message,setMessage]=useState(''),[current,setCurrent]=useState(''),[next,setNext]=useState(''),[devices,setDevices]=useState<HostDevice[]|null>(null);
 async function rename(e:FormEvent){e.preventDefault();try{await api('/device/name','POST',{name},session.csrfToken);await reload();setMessage('设备名称已保存');}catch(e){setMessage((e as Error).message);}}
 async function password(e:FormEvent){e.preventDefault();try{await api('/password','POST',{currentPassword:current,newPassword:next},session.csrfToken);await reload();setCurrent('');setNext('');setMessage('密码已更新');}catch(e){setMessage((e as Error).message);}}
 return <><div className="section-heading"><div><span className="eyebrow">THIS DEVICE</span><h1>一个设备，多个小空间</h1><p>为每位使用者创建账号，分别记录练习。</p></div></div><div className="settings-grid"><section className="panel"><h2>当前设备</h2><form onSubmit={rename}><label className="form-label">设备名称<input aria-label="设备名称" className="field" value={name} required maxLength={64} onChange={e=>setName(e.target.value)}/></label><button className="secondary">保存设备名称</button></form><p className="muted small">首次访问：{new Date(session.device.firstSeenUtc).toLocaleDateString('zh-CN')}</p><p className="muted small">设备按当前浏览器的站点数据识别。换浏览器、清除此站数据或更换访问地址，可能识别为新设备；服务器上的旧记录仍保留。</p></section><section className="panel"><h2>本设备的账号 <small>{session.accounts.length}</small></h2><div className="device-accounts">{session.accounts.map(a=><div key={a.id}><span className="avatar">{a.displayName[0]}</span><strong>{a.displayName}</strong><small>{session.user?.id===a.id?'正在使用':''}</small></div>)}</div><button className="primary" onClick={onRegister}>＋ 创建另一个账号</button>{session.user&&<button className="text-button" onClick={()=>void onLogout()}>退出当前账号</button>}</section>{session.user&&<section className="panel"><h2>修改当前账号密码</h2><form onSubmit={password}><label className="form-label">当前密码<input className="field" type="password" required autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)}/></label><label className="form-label">新密码<input className="field" type="password" required minLength={8} maxLength={128} autoComplete="new-password" value={next} onChange={e=>setNext(e.target.value)}/></label><button className="secondary">更新密码</button></form></section>}{session.isHost&&<section className="panel"><h2>部署主机上的设备清单</h2><p className="muted">只有在主机本机访问时可查看。</p><button className="secondary" onClick={()=>api<HostDevice[]>('/host/devices').then(setDevices).catch(e=>setMessage(e.message))}>读取所有访问设备</button>{devices&&<div className="host-devices">{devices.map(d=><article key={d.id}><strong>{d.name}</strong><p>{d.accountCount} 个账号 · {d.lastIp}</p><small>{d.userAgent}</small><p className="small">最近访问 {new Date(d.lastSeenUtc).toLocaleString('zh-CN')}</p></article>)}</div>}</section>}</div>{message&&<div className="notice" role="status">{message}</div>}</>;
}
