import React from 'react'
import {createRoot} from 'react-dom/client'
import {useEffect,useRef,useState} from 'react'
import {Download,History,Bookmark,Settings,ArrowLeftRight,CircleHelp,Link2,Clipboard,Search,RefreshCw,Database,Check,LoaderCircle,X,Trash2,Film,FileUp,ChevronDown,FolderOpen,ShieldCheck,Plus,Copy,MonitorDown,ChevronRight,Clock,Music,Info,TriangleAlert} from 'lucide-react'
import * as engine from './engine'
const nav=[['Загрузчик',Download],['Конвертер',ArrowLeftRight],['История',History],['Сохранённые',Bookmark]]
const platforms=[['youtube','YouTube','youtube.com youtu.be youtube-nocookie.com'],['vk','VK Видео','vk.com vk.ru vkvideo.ru'],['rutube','Rutube','rutube.ru'],['dzen','Дзен','dzen.ru zen.yandex.ru'],['tiktok','TikTok','tiktok.com'],['vimeo','Vimeo','vimeo.com']]
const fmtList=['MP4','WebM','MKV','MOV','AVI','MP3','M4A','AAC','WAV','FLAC','OGG']
const modes=[{value:'auto',label:'Авто'},{value:'stable',label:'yt-dlp Stable'},{value:'nightly',label:'yt-dlp Nightly'},{value:'pytube',label:'PyTubeFix'}]
const defaults={engine:'auto',ask:false,check:true,history:true,quality:'Лучшее'}
function read(k,d){try{return JSON.parse(localStorage.getItem('vdl-'+k))??d}catch{return d}}
function write(k,v){try{localStorage.setItem('vdl-'+k,JSON.stringify(v));return true}catch{return false}}
function parse(raw){
 let u
 try{u=new URL(raw.trim())}catch{}
 if(!u||!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port)throw Error('Вставьте полную ссылку, начинающуюся с https://')
 const platform=platforms.find(p=>p[2].split(' ').some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))
 const ext=u.pathname.match(/\.(mp4|webm|mov|mkv|m4a|wav|mp3|ogg|flac|m3u8)$/i)?.[1]?.toLowerCase()
 if(!ext&&u.pathname==='/'&&!u.search)throw Error('Нужна ссылка на конкретное видео.')
 return {url:u.href,ext,platform:platform?.[1]||u.hostname,title:u.hostname+u.pathname}
}
function size(b){return b>1048576?(b/1048576).toFixed(1)+' МБ':Math.ceil(b/1024)+' КБ'}
function date(t){return new Date(t).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}
function Badge({name}){const p=platforms.find(p=>p[1]===name);return p?<img className={'brand '+p[0]} src={'/logos/'+p[0]+'.svg'} alt=""/>:<Film size={21}/>}
function Select({value,onChange,options,label}){return <label className="select"><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map((x,i)=><option key={i} value={x.value??x}>{x.label??x}</option>)}</select><ChevronDown size={17}/></label>}
function Dialog({title,close,children}){
 const ref=useRef()
 useEffect(()=>{const n=ref.current;n.showModal();return ()=>n.close()},[])
 return <dialog ref={ref} aria-label={title} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}><div className="modal"><div className="row"><h2>{title}</h2><button className="icon" aria-label="Закрыть" onClick={close}><X/></button></div>{children}</div></dialog>
}
export default function Page(){
 const [tab,setTab]=useState(0),[dialog,setDialog]=useState(''),[prefs,setPrefs]=useState(defaults)
 const [saved,setSaved]=useState([]),[history,setHistory]=useState([]),[url,setUrl]=useState(''),[info,setInfo]=useState(),[choice,setChoice]=useState(0)
 const [destination,setDestination]=useState(null),[manual,setManual]=useState(''),[picking,setChoosing]=useState(false),[folderError,setFolderError]=useState('')
 const choosing=useRef(false)
 const [loginPanel,setLoginPanel]=useState(false),[opened,setOpened]=useState(false)
 const youtube=(()=>{try{const u=new URL(url.trim());return u.protocol==='https:'&&['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be'].includes(u.hostname)}catch{return false}})()
 const [done,setDone]=useState(null)
 const [versions,setVersions]=useState([]),[checked,setChecked]=useState(0),[status,setStatus]=useState(''),[updating,setUpdating]=useState(''),[upError,setUpError]=useState('')
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[toast,setToast]=useState(''),[file,setFile]=useState(null),[fmt,setFmt]=useState('MP4'),[filter,setFilter]=useState(''),[adding,setAdding]=useState(''),[addError,setAddError]=useState('')
 const timer=useRef(),box=useRef(),task=useRef(),lock=useRef(false),fileInput=useRef()
 function tell(s){clearTimeout(timer.current);setToast(s);timer.current=setTimeout(()=>setToast(''),3600)}
 async function check(install=false){
   if(lock.current)return
   lock.current=true;setUpError('')
   setUpdating(install?'Проверяем версии…':'Проверяем наличие обновлений…')
   try{
    const result=await engine.api(install?'update':'check',{},setUpdating)
    setVersions(result.engines)
    const failed=result.engines.some(x=>x.error)
    setStatus(failed?'Ошибка проверки':result.newer?'Есть обновления':'Актуальны')
    if(install){
     const n=result.engines.filter(x=>x.changed).length
     if(n)setInfo(null)
     tell(n?'Обновлено движков — '+n:failed?'Проверьте сообщения движков':'Все версии актуальны')
    }
    const now=Date.now();setChecked(now);write('checked',now)
   }catch(e){setStatus('');setUpError(install?e.message+' Текущая версия сохранена.':'Не удалось проверить обновления. Попробуйте ещё раз.')}
   finally{lock.current=false;setUpdating('')}
 }
 useEffect(()=>{
   const p={...defaults,...read('prefs',{})}
   setPrefs(p);setSaved(read('saved',[]));setHistory(read('history',[]));setChecked(read('checked',0))
   if(p.check)check()
   else engine.api('status').then(v=>setVersions(v.engines)).catch(e=>setUpError(e.message))
 },[])
 function pref(key,value){const next={...prefs,[key]:value};setPrefs(next);write('prefs',next);if(key==='check'&&value)check()}
 function list(type,items){if(!write(type,items))tell('Хранилище браузера недоступно');(type==='saved'?setSaved:setHistory)(items)}
 function bookmark(item){
   const has=saved.some(x=>x.url===item.url)
   list('saved',has?saved.filter(x=>x.url!==item.url):[{url:item.url,title:item.title,platform:item.platform,time:Date.now()},...saved])
   tell(has?'Ссылка удалена':'Ссылка сохранена')
 }
 function record(item,details){if(prefs.history)list('history',[{url:item.url,title:item.title,platform:item.platform,time:Date.now(),details},...history].slice(0,150))}
 function go(i){setDone(null);setTab(i);setFilter('');setError('');setDialog('')}
 function change(v){setLoginPanel(false);setOpened(false);setDone(null);setUrl(v);setInfo(null);setError('')}
 function useLink(v){go(0);change(v);setTimeout(()=>box.current?.focus(),50)}
 async function paste(){
   try{const t=await navigator.clipboard.readText();if(!t)throw Error();change(t.trim())}
   catch{setError('Вставьте ссылку с помощью Ctrl + V или через меню поля ввода.')}
   box.current?.focus()
 }
 async function run(label,fn){
   if(task.current||choosing.current)return
   setDone(null)
   const c=new AbortController();task.current=c;setBusy(label);setError('')
   const progress=v=>{if(task.current===c)setBusy(v)}
   try{await fn(c.signal,progress)}
   catch(e){if(!c.signal.aborted){setError(e.message);if(/^YouTube (просит|требует)/.test(e.message))setLoginPanel(true)}}
   finally{if(task.current===c){setBusy('');task.current=null}}
 }
 function cancel(){task.current?.abort();task.current=null;setBusy('')}
 async function openYoutube(){
   run('Открываем отдельное окно Firefox…',async(signal,show)=>{
    await engine.api('youtube-open',{url},show,signal)
    setOpened(true)
   })
 }
 function find(e,useYoutubeProfile=false){
   e?.preventDefault()
   if((updating&&updating!=='Проверяем наличие обновлений…')||busy)return
   if(!url.trim()){setError('Сначала вставьте ссылку на видео.');box.current?.focus();return}
   setInfo(null)
   run('Проверяем ссылку…',async(signal,show)=>{
    const item=parse(url)
    const result=await engine.api('analyze',{url:item.url,useYoutubeProfile,engine:prefs.engine},show,signal)
    signal.throwIfAborted()
    const best=result.formats.findIndex(f=>f.height===parseInt(prefs.quality)&&f.acodec!=='none')
    setChoice(Math.max(0,best));setInfo({...item,...result,useYoutubeProfile});setLoginPanel(false)
   })
 }
 function displayFolder(item){
  setDestination(item)
  setManual(item.folder)
  setFolderError('')
 }
 useEffect(()=>{
  let current=true
  function sync(){
   if(!task.current&&!choosing.current)engine.api('destination').then(x=>{
    if(current&&!task.current&&!choosing.current)displayFolder(x)
   }).catch(e=>{if(current)setFolderError(e.message)})
  }
  sync()
  return ()=>{current=false}
 },[])
 async function chooseFolder(action='select-folder',payload={},signal){
  if(choosing.current)return false
  choosing.current=true
  setChoosing(true);setFolderError('')
  try{
   const next=await engine.api(action,payload,()=>{},signal)
   if(next.cancelled)return false
   displayFolder(next)
   setDone(null)
   if(!signal)tell('Папка сохранения изменена')
   return true
  }catch(e){
   if(!signal?.aborted)setFolderError(e.message)
   return false
  }finally{choosing.current=false;setChoosing(false)}
 }
 async function beforeSave(signal,show){
  if(!prefs.ask)return true
  show('Выберите папку в окне Windows…')
  const ok=await chooseFolder('select-folder',{},signal)
  signal.throwIfAborted()
  if(ok)show('Подготовка файла…')
  return ok
 }
 async function folder(){
  try{displayFolder(await engine.api('folder'))}catch(e){setFolderError(e.message)}
 }
 const folderBusy=!!busy||picking
 const folderControl=<div className="folder-control">
   <div className="destination">
    <button className="pathbutton" disabled={picking} onClick={folder} title="Открыть в Проводнике">
     <FolderOpen/><span><strong>Папка сохранения</strong><small>{destination?.folder||'Получаем путь…'}</small></span>
    </button>
    <button className="secondary" disabled={folderBusy} onClick={()=>chooseFolder()}>{picking?'Выбор…':'Выбрать папку'}</button>
   </div>
   {folderError&&<div className="error" role="alert">{folderError}</div>}
 </div>
 function download(){
   const f=info.formats[choice]
   run('Начинаем загрузку…',async(signal,show)=>{
    if(!await beforeSave(signal,show))return
    const result=await engine.api('download',{url:info.url,engine:prefs.engine,preferred:info.engine,title:info.title,code:f.code,useYoutubeProfile:info.useYoutubeProfile},show,signal)
    signal.throwIfAborted()
    setDone(result)
    record(info,result.engineName+' · '+f.label+' · '+size(result.size))
   })
 }
 function convert(){
  run('Подготовка файла…',async(signal,show)=>{
   if(!await beforeSave(signal,show))return
   const q=new URLSearchParams({name:file.name,format:fmt.toLowerCase()})
   const result=await engine.api('convert?'+q,file,show,signal)
   signal.throwIfAborted()
   setDone(result)
  })
 }
 const isSaved=info&&saved.some(x=>x.url===info.url)
 const progress=done?<div className="progress complete" role="status"><Check/><span>Сохранено в {done.folder}<br/>{done.engineName&&done.engineName+" · "}{done.name} · {size(done.size)}</span><button onClick={folder}><FolderOpen/>Открыть папку</button></div>:busy&&<div className="progress" role="status"><LoaderCircle className="spin"/>{busy}<button onClick={cancel}>Отмена</button></div>
 const notice=error&&<div className="error" role="alert"><TriangleAlert/>{error}</div>
 const items=tab===2?history:saved
 const shown=items.filter(x=>(x.title+' '+x.url).toLowerCase().includes(filter.toLowerCase()))
 const settings=dialog==='Настройки'
 return <>
  <header><div className="bar">
   <button className="logo" disabled={!!busy&&tab!==0} onClick={()=>go(0)}><img alt="" src="/favicon.svg"/>VDL</button>
   <nav>{nav.map(([title,I],i)=><button key={title} disabled={!!busy&&tab!==i} onClick={()=>go(i)} aria-current={tab===i?'page':undefined}><I/>{title}</button>)}</nav>
   <div className="tools">{[['Справка',CircleHelp],['Настройки',Settings]].map(([label,I])=><button key={label} className="icon" aria-label={label} title={label} onClick={()=>setDialog(label)}><I/></button>)}</div>
  </div></header>
  {tab===0?<main className="home">
   <div className="visual" aria-hidden="true"><img src="/play.svg" alt=""/></div>
   <h1>Скачать видео</h1>
   <form noValidate onSubmit={find} className="searchbox">
    <div className="inputrow"><Link2 className="link"/><input ref={box} type="url" inputMode="url" disabled={!!busy} value={url} onChange={e=>change(e.target.value)} placeholder="Вставьте ссылку на видео" aria-label="Ссылка на видео" autoComplete="off"/>
    {url?<button type="button" className="icon" aria-label="Очистить" disabled={!!busy} onClick={()=>{change('');box.current.focus()}}><X/></button>:<button type="button" className="paste" title="Вставить из буфера обмена" aria-label="Вставить из буфера обмена" onClick={paste}><Clipboard/>Вставить</button>}</div>
    <button className="primary" type="submit" disabled={folderBusy||(!!updating&&updating!=='Проверяем наличие обновлений…')}><Search/>Найти видео</button>
   </form>
   {notice}
   {youtube&&<div className="yt-login">
    <button className="yt-toggle" type="button" disabled={!!busy} aria-expanded={loginPanel} onClick={()=>setLoginPanel(x=>!x)}><Badge name="YouTube"/>{loginPanel?'Скрыть параметры входа':info?.useYoutubeProfile?'Вход для этого ролика':'Вход через Firefox'}<ChevronDown/></button>
    {loginPanel&&<section className="panel yt-options">
     <h3>Отдельный вход на YouTube</h3>
     <p>Откройте ролик в отдельном окне Firefox. Войдите на YouTube, пройдите проверку, если она появится, и закройте это окно.</p>
     <button type="button" className="secondary" disabled={!!busy} onClick={openYoutube}><MonitorDown/>{opened?'Снова открыть Firefox':'Открыть Firefox'}</button>
     <p>Кнопка ниже разрешает yt-dlp использовать cookies отдельного профиля для поиска и скачивания этого ролика. Обычные профили не используются. YouTube может ограничить аккаунт. Вход не гарантирует доступ.</p>
     <button type="button" className="primary" disabled={!!busy||!!updating||picking} onClick={()=>find(null,true)}><Search/>Найти с моим входом</button>
     <p className="yt-note">Для выхода откройте это окно снова и выйдите из аккаунта на YouTube. <a href="https://www.mozilla.org/firefox/new/" target="_blank" rel="noreferrer">Скачать Firefox</a></p>
    </section>}
    {info?.useYoutubeProfile&&<p className="yt-note">Скачивание будет выполнено с вашим входом. Для обычного поиска нажмите «Найти видео».</p>}
   </div>}
   <div className="brands">{platforms.map(([id,n])=><span key={id}><Badge name={n}/>{n}</span>)}</div>
   {folderControl}
   {info&&<div className="panel result">
    <div className="row"><div className="tile"><Badge name={info.platform}/></div><div className="grow"><h3>{info.title}</h3><div className="meta">{info.platform} · {info.engineName}{info.attempts?.length>0?' (резерв)':''}{info.duration?' · '+Math.floor(info.duration/60)+':'+String(Math.floor(info.duration%60)).padStart(2,'0'):''}</div></div>
    <button className={'icon '+(isSaved?'chosen':'')} aria-label={isSaved?'Убрать из сохранённых':'Сохранить ссылку'} title="Сохранить ссылку" onClick={()=>bookmark(info)}><Bookmark fill={isSaved?'currentColor':'none'}/></button></div>
    <div className="actions"><Select label="Качество и формат" value={choice} onChange={i=>setChoice(+i)} options={info.formats.map((f,i)=>({value:i,label:f.label}))}/><button className="primary" onClick={download} disabled={folderBusy||!!updating&&updating!=='Проверяем наличие обновлений…'}><Download/>Скачать</button></div>
   </div>}
   {progress}
   <section className="panel bases">
    <div className="row"><div className="tile"><Database/></div><div className="grow">
     <div className="basehead"><h3>Движки загрузки</h3>{status&&!updating&&<span className={'status '+(status!=='Актуальны'?'upgrade':'')}>{status==='Актуальны'&&<Check/>}{status}</span>}</div>
     <div className="meta">{modes.find(m=>m.value===prefs.engine)?.label}<span className="dot">·</span>{updating|| (checked?'Проверено '+date(checked):prefs.check?'Проверка обновлений':'Автопроверка отключена')}</div>
    </div><button className="secondary" disabled={folderBusy||!!updating} onClick={()=>check(true)}><RefreshCw className={updating?'spin':''}/>{updating?(updating.startsWith('Провер')?'Проверка…':'Обновление…'):'Обновить все базы'}</button></div>
    <div className="engines" aria-live="polite">{versions.map(x=><div key={x.id}><strong>{x.name}</strong><span>{x.version||'Недоступен'}{x.newer?' → '+x.latest:x.changed?' ✓':''}</span>{x.error&&<small>{x.error}</small>}</div>)}</div>
    {upError&&<div className="error">{upError}</div>}
   </section>
  </main>:<main className="inner">
    <div className="row"><h1>{nav[tab][0]}</h1>{tab===3?<button className="secondary" onClick={()=>{setAdding('');setAddError('');setDialog('Сохранить ссылку')}}><Plus/>Добавить</button>:tab===2&&!!items.length&&<button className="plain" onClick={()=>setDialog('Очистить историю?')}><Trash2/>Очистить</button>}</div>
    {tab===1?<section className="panel converter">
     <button className="drop" disabled={!!busy} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy){setDone(null);setFile(e.dataTransfer.files[0]);setError('')}}} onClick={()=>fileInput.current.click()}><FileUp/><h3>{file?file.name:'Выберите файл или перетащите его сюда'}</h3><div className="meta">{file?size(file.size)+' · Заменить файл':'Видео и аудио обрабатываются на вашем устройстве'}</div></button>
     <input type="file" ref={fileInput} hidden accept="audio/*,video/*,.mkv,.mov,.webm" onChange={e=>{setDone(null);setFile(e.target.files[0]);setError('')}}/>
     {folderControl}
     <div className="actions"><Select label="Выходной формат" value={fmt} onChange={setFmt} options={fmtList}/><button className="primary" disabled={!file||folderBusy} onClick={convert}><ArrowLeftRight/>Конвертировать</button></div>{progress}{notice}
    </section>:<>
    {!!items.length&&<div className="filter"><Search/><input placeholder="Поиск по названию или ссылке" aria-label="Поиск в списке" value={filter} onChange={e=>setFilter(e.target.value)}/></div>}
    {!shown.length?<div className="panel empty">{tab===2?<History/>:<Bookmark/>}<h3>{filter?'Ничего не найдено':tab===2?'История пока пуста':'Пока нет сохранённых ссылок'}</h3><p>{filter?'Измените поисковый запрос.':tab===2?'Здесь появятся успешно скачанные файлы.':'Добавьте ссылку или нажмите на закладку в карточке видео.'}</p></div>:
     <div className="panel entries">{shown.map((x,i)=><div className="row" key={x.time+'-'+i}><div className="tile"><Badge name={x.platform}/></div><button className="item grow" onClick={()=>useLink(x.url)}><h3>{x.title}</h3><span className="meta">{x.details||x.platform} · {date(x.time)}</span></button><button className="icon" aria-label="Копировать ссылку" title="Копировать ссылку" onClick={async()=>{try{await navigator.clipboard.writeText(x.url);tell('Ссылка скопирована')}catch{useLink(x.url)}}}><Copy/></button><button className="icon" aria-label="Удалить запись" onClick={()=>list(tab===2?'history':'saved',items.filter(y=>y!==x))}><Trash2/></button></div>)}</div>}
    </>}
  </main>}
  <footer><ShieldCheck/>VDL работает локально на этом компьютере</footer>
  {dialog&&<Dialog title={dialog} close={()=>setDialog('')}>
   {settings?<>
    {folderControl}
    <details className="manual-folder">
     <summary>Указать путь вручную</summary>
     <form onSubmit={e=>{e.preventDefault();chooseFolder('set-folder',{folder:manual})}}>
      <div className="filter"><input aria-label="Полный путь к папке" placeholder="D:&#92;Видео" value={manual} required onChange={e=>setManual(e.target.value)}/></div>
      <button className="secondary" disabled={!manual.trim()||folderBusy}>Сохранить путь</button>
     </form>
    </details>
    {!destination?.isDefault&&destination&&<button className="default-folder" disabled={folderBusy} onClick={()=>chooseFolder('set-folder',{reset:true})}>Вернуть папку VDL&#92;Downloads</button>}
    <div className="setting driver">Движок загрузки<Select label="Движок загрузки" value={prefs.engine} options={modes} onChange={v=>{pref('engine',v);setInfo(null);setError('')}}/></div>
    <p>{prefs.engine==='auto'?'При техническом сбое VDL попробует Nightly после Stable. Для публичных видео YouTube есть ещё PyTubeFix. При запросе входа переключение остановится.':prefs.engine==='pytube'?'Только публичные ролики YouTube без входа.':'Выбран один движок. Автопереключение отключено.'}</p>
    <label className="setting">Спрашивать папку перед каждым сохранением<input type="checkbox" checked={prefs.ask} onChange={e=>pref('ask',e.target.checked)}/></label>
    <div className="setting">Качество по умолчанию<Select label="Качество" value={prefs.quality} options={['Лучшее','2160p','1080p','720p','480p','360p']} onChange={v=>pref('quality',v)}/></div>
    {['check','history'].map(k=><label key={k} className="setting">{k==='check'?'Проверять обновления при открытии':'Сохранять историю загрузок'}<input type="checkbox" checked={prefs[k]} onChange={e=>pref(k,e.target.checked)}/></label>)}
    <p>VDL запоминает папку для загрузок и конвертации. Остальные настройки, история и закладки хранятся в браузере.</p>
   </>:dialog==='Справка'?<>
    <h3>Как скачать видео?</h3><p>Вставьте публичную ссылку на ролик и нажмите «Найти видео». Выберите доступное качество, затем нажмите «Скачать». Можно вставить и прямую ссылку на файл.</p>
    <p>Скачивайте материалы, на использование которых у вас есть права. Часть площадок требует входа или ограничивает доступ. Защищённые видео, прямые эфиры и плейлисты не поддерживаются. Для некоторых роликов доступны только отдельные дорожки.</p>
    <h3>Как войти на YouTube?</h3><p>Вставьте ссылку, выберите «Вход через Firefox» и войдите в отдельном окне. Закройте его и нажмите «Найти с моим входом». После замены ссылки поиск снова выполняется без входа. Для выхода откройте то же окно и выйдите из аккаунта YouTube.</p><h3>Что обновляется?</h3><p>«Обновить все базы» проверяет Stable и Nightly одного проекта yt-dlp на GitHub и независимый PyTubeFix на PyPI. VDL сверяет SHA-256 и проверяет запуск. Предыдущие версии сохраняются в bin с окончанием .previous. В режиме «Авто» с входом используется только Stable.</p>
    <h3>Где обрабатываются данные?</h3><p>Запросы к площадкам выполняются с вашего компьютера. Путь к готовым файлам показан под списком площадок. Нажмите «Выбрать папку», чтобы его изменить. В настройках можно включить выбор перед каждым сохранением.</p><a href="/licenses.txt" target="_blank" rel="noreferrer">Компоненты и лицензии</a>
   </>:dialog==='Сохранить ссылку'?<form onSubmit={e=>{e.preventDefault();try{const x=parse(adding);if(saved.some(y=>y.url===x.url))throw Error('Эта ссылка уже сохранена.');bookmark(x);setDialog('')}catch(e){setAddError(e.message)}}}><div className="filter"><Link2/><input aria-label="Новая ссылка" value={adding} onChange={e=>setAdding(e.target.value)} placeholder="https://…" required/></div>{addError&&<p className="error">{addError}</p>}<button className="primary"><Bookmark/>Сохранить</button></form>:<><p>Записи будут удалены из этого браузера. Скачанные файлы останутся на устройстве.</p><button className="primary" onClick={()=>{list('history',[]);setDialog('')}}>Очистить историю</button></>}
  </Dialog>}
  {toast&&<div className="toast" role="status">{toast}</div>}
 </>
}

createRoot(document.getElementById('app')).render(<Page/>)
