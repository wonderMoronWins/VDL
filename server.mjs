import http from 'node:http'
import {spawn} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {createWriteStream,existsSync} from 'node:fs'
import {mkdir,readFile,writeFile,rename,rm,stat,mkdtemp} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {pipeline} from 'node:stream/promises'
import {createInterface} from 'node:readline'

const root=path.dirname(fileURLToPath(import.meta.url)), win=process.platform==='win32'
const bin=path.join(root,'bin'),web=path.join(root,'web'),defaultOut=path.join(root,'Downloads')
const asset=win?'yt-dlp.exe':'yt-dlp',engine=path.join(bin,asset)
const ff=win?path.join(bin,'ffmpeg.exe'):'/usr/bin/ffmpeg',ffdir=path.dirname(ff)
const key=randomBytes(32).toString('hex'), host='127.0.0.1'

const versionRE=/^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d+)?$/
const audio=['mp3','m4a','wav','flac','ogg','aac']
const video=['mp4','mkv','mov','webm','avi']
const ytOpts=['--ignore-config','--no-plugin-dirs','--no-playlist','--playlist-end','1','--no-cache-dir','--encoding','utf-8','--no-colors','--windows-filenames','--ffmpeg-location',ffdir,'--no-js-runtimes','--js-runtimes','node:'+process.execPath,'--socket-timeout','20','--extractor-retries','1','--retries','3','--fragment-retries','3']
let origin,working=false
const running=new Set()
function kill(child){
 if(!child.pid||child.exitCode!==null)return
 if(win){
  const taskkill=path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe')
  const k=spawn(taskkill,['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'})
  k.on('error',()=>child.kill())
 }else child.kill('SIGKILL')
}
function command(file,args,{signal,timeout=90000,line,dir=root,env=process.env}={}){
 return new Promise((ok,fail)=>{
  signal?.throwIfAborted()
  const child=spawn(file,args,{cwd:dir,env,shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']})
  running.add(child)
  let result='',err='',expired=false,tooBig=false
  const stop=()=>kill(child)
  signal?.addEventListener('abort',stop,{once:true})
  const timer=setTimeout(()=>{expired=true;stop()},timeout)
  if(line)createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line)
  else child.stdout.setEncoding('utf8').on('data',d=>{
   if(result.length>48000000){tooBig=true;stop()}else result+=d
  })
  child.stderr.setEncoding('utf8').on('data',d=>{err=(err+d).slice(-6000)})
  child.on('error',e=>fail(new Error('Не удалось запустить '+path.basename(file)+'. '+e.message)))
  child.on('close',code=>{
   clearTimeout(timer);running.delete(child);signal?.removeEventListener('abort',stop)
   if(expired)fail(Error('Истекло время ожидания. Проверьте соединение и повторите попытку.'))
   else if(tooBig)fail(Error('Слишком много данных. Укажите ссылку на один ролик.'))
   else if(signal?.aborted)fail(Error('Операция отменена.'))
   else if(code!==0)fail(Error(err.trim()||'Процесс завершился с кодом '+code))
   else ok(result.trim())
  })
 })
}
function reason(e){
 const s=String(e.message||e)
 if(/sign in to confirm (?:you.re|you are) not a bot|confirm you.re not a bot/i.test(s))return 'YouTube просит подтвердить, что вы человек. Откройте ролик и пройдите проверку на YouTube. Если запрос останется, попробуйте позже.'
 if(/could not (?:copy|find).*cookie|failed to (?:decrypt|load).*cookie|error loading cookies|cookie database/i.test(s))return 'Не удалось использовать отдельный профиль Firefox. Завершите вход, закройте его окно и повторите попытку.'
 if(/\[youtube[^\]]*\]/i.test(s)&&/login required|log in|sign.in|confirm your age|members.only|private video|authorization/i.test(s))return 'YouTube требует входа или разрешения на просмотр. Проверьте доступ к ролику в своём аккаунте.'
 let t=''
 if(/DRM.protected|protected by DRM/i.test(s))t='Видео защищено DRM. VDL не поддерживает его скачивание.'
 else if(/login required|log in|sign.in|confirm your age|members.only|private video|cookies|authorization/i.test(s))t='Источник требует входа или подтверждения доступа. Проверьте доступность ролика на сайте.'
 else if(/not available in your country|geo.restrict/i.test(s))t='Видео недоступно в вашем регионе.'
 else if(/HTTP Error 403/i.test(s))t='Площадка отклонила запрос (403). Проверьте доступность видео без входа и обновите базы.'
 else if(/HTTP Error 429/i.test(s))t='Площадка временно ограничила частоту запросов. Повторите позже.'
 else if(/Unsupported URL/i.test(s))t='Для этой ссылки нет обработчика. Проверьте адрес самого видео и обновите базы.'
 else if(/format is not available|no video formats|no formats found/i.test(s))t='Не удалось получить выбранное качество. Проверьте обновления и попробуйте «Лучшее качество».'
 else if(/ENOSPC|No space left/i.test(s))t='На диске закончилось место.'
 else if(/fetch failed/i.test(s))t='Не удалось подключиться к серверу обновлений. Проверьте интернет.'
 const diagnostic=s.replace(/https?:\/\/\S+/gi,'[ссылка]').split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(-540)
 return t?t+' '+diagnostic:diagnostic
}
async function version(exe=engine){
 const value=await command(exe,['--ignore-config','--no-plugin-dirs','--version'],{timeout:35000})
 if(!versionRE.test(value))throw Error('Не удалось проверить версию yt-dlp.')
 return value
}
const drivers={
 stable:{name:'yt-dlp Stable',file:engine,repo:'yt-dlp'},
 nightly:{name:'yt-dlp Nightly',file:path.join(bin,win?'yt-dlp-nightly.exe':'yt-dlp-nightly'),repo:'yt-dlp-nightly-builds'},
 pytube:{name:'PyTubeFix',file:path.join(bin,'pytubefix')}
}
const python=win?path.join(bin,'python','python.exe'):'python3'
async function bridge(args,opts={}){
 const raw=await command(python,['-B','-X','utf8',path.join(root,'bridge.py'),...args],opts)
 return JSON.parse(raw.split('\n').at(-1))
}
async function installed(id){
 return id==='pytube'?bridge(['version']):version(drivers[id].file)
}
async function latest(id){
 const repo=drivers[id].repo
 const api=repo?'https://api.github.com/repos/yt-dlp/'+repo+'/releases/latest':'https://pypi.org/pypi/pytubefix/json'
 const r=await fetch(api,{headers:{'User-Agent':'VDL-Local/2.0'},signal:AbortSignal.timeout(20000)})
 if(!r.ok)throw Error((repo?'GitHub':'PyPI')+' вернул код '+r.status)
 const m=await r.json()
 if(!repo){
  const v=m.info.version,f=m.urls.find(a=>!a.yanked&&a.filename==='pytubefix-'+v+'-py3-none-any.whl')
  if(!/^\d+\.\d+\.\d+$/.test(v)||!f||!f.url.startsWith('https://files.pythonhosted.org/packages/')||! /^[a-f0-9]{64}$/.test(f.digests.sha256)||!(f.size>0&&f.size<15000000))throw Error('Не удалось проверить выпуск PyTubeFix.')
  return {version:v,url:f.url,size:f.size,digest:f.digests.sha256}
 }
 const v=m.tag_name,f=m.assets?.find(x=>x.name===asset)
 const url='https://github.com/yt-dlp/'+repo+'/releases/download/'+v+'/'+asset
 if(m.prerelease||m.draft||!versionRE.test(v)||!f||f.browser_download_url!==url||!/^sha256:[a-f0-9]{64}$/.test(f.digest)||!(f.size>0&&f.size<125000000))throw Error('Не удалось подтвердить данные официального выпуска.')
 return {version:v,url,digest:f.digest.slice(7),size:f.size}
}
const newer=(a,b)=>a.localeCompare(b,'en',{numeric:true})>0
async function upgrade(id,meta,send,signal){
 const {file,name}=drivers[id],backup=file+'.previous'
 send('Загружаем '+name+' '+meta.version+'…')
 const temp=await mkdtemp(path.join(bin,'update-')),candidate=path.join(temp,asset)
 try{
  const r=await fetch(meta.url,{redirect:'follow',signal:AbortSignal.any([signal,AbortSignal.timeout(160000)])})
  if(!r.ok||!r.url.startsWith('https://'))throw Error('Не удалось получить файл обновления.')
  const hash=createHash('sha256');let n=0
  await pipeline(r.body,async function*(chunks){
   for await (const chunk of chunks){n+=chunk.length;if(n>meta.size)throw Error('Размер пакета не совпадает.');hash.update(chunk);yield chunk}
  },createWriteStream(candidate,{mode:0o755,flags:'wx'}),{signal})
  if(n!==meta.size||hash.digest('hex')!==meta.digest)throw Error('Не совпала контрольная сумма SHA-256.')
  send('Проверяем запуск новой версии…')
  const staged=id==='pytube'?path.join(temp,'package'):candidate
  const v=id==='pytube'?await bridge(['prepare',candidate,staged],{signal}):await version(candidate)
  if(v!==meta.version)throw Error('Версия пакета не совпадает с заявленной.')
  signal.throwIfAborted()
  const had=existsSync(file)
  if(had){
   await rm(backup,{recursive:true,force:true})
   await rename(file,backup)
  }
  try{
   await rename(staged,file)
   if(await installed(id)!==meta.version)throw Error('Ошибка запуска новой версии.')
  }catch(e){
   if(existsSync(file))await rename(file,staged)
   if(had)await rename(backup,file)
   throw e
  }
 }finally{await rm(temp,{recursive:true,force:true}).catch(()=>{})}
}
async function inventory(action,send,signal){
 async function inspect(id){
  const item={id,name:drivers[id].name}
  try{
   try{item.version=await installed(id)}catch(e){if(action==='status')throw e}
   if(action!=='status'){
    const meta=await latest(id)
    item.latest=meta.version
    item.newer=!item.version||newer(meta.version,item.version)
    if(action==='update'&&item.newer){
     await upgrade(id,meta,send,signal)
     Object.assign(item,{changed:true,newer:false,version:meta.version})
    }
   }
  }catch(e){item.error=reason(e)}
  return item
 }
 const engines=[]
 if(action==='update'){
  for(const id of Object.keys(drivers)){signal.throwIfAborted();engines.push(await inspect(id))}
 }else engines.push(...await Promise.all(Object.keys(drivers).map(inspect)))
 return {engines,version:engines[0].version,newer:engines.some(x=>x.newer)}
}
async function tube(action,data,send,signal){
 const url=youtubePage(data.url)
 if(action==='analyze'){
  const {title,duration,heights,audio}=await bridge(['analyze',url],{signal,timeout:140000})
  const formats=heights.length?[{code:'best',label:'Лучшее качество · Авто'},...heights.map(height=>({height,code:String(height),label:height+'p · Видео'}))]:[]
  if(audio||heights.length)formats.push(...['mp3','m4a','flac'].map(code=>({code,label:code.toUpperCase()+' · Аудио'})))
  return {title,duration,formats}
 }
 const q=String(data.code),sound=['m4a','mp3','flac'].includes(q)
 return inTemp(async dir=>{
  const files=await bridge(['download',url,q],{dir,signal,timeout:86400000})
  if(!files.length||files.length>2||files.some(f=>!['audio.mp4','video.mp4'].includes(f)))throw Error('Неверный результат загрузки.')
  const target='media.'+(sound?q:'mp4')
  send('Обработка файла…')
  const opts=sound?['-vn',...(q==='flac'?['-c:a','flac']:['-c:a',q==='mp3'?'libmp3lame':'aac','-b:a','192k'])]:['-c','copy']
  await command(ff,['-nostdin','-v','error',...files.flatMap(f=>['-i',f]),...opts,target],{dir,signal,timeout:86400000})
  return finish(path.join(dir,target),data.title||'VDL')
 })
}
const stopRetry=/sign.in|log.in|login|account|confirm|cookies?|authorization|authenticat|private|members.only|subscription|premium.only|captcha|bot\b|\b(401|403|407|429|451)\b|forbidden|restricted|blocked|DRM|geo.restrict|country|region|copyright|not available in|age.gate|access denied|rate.limit|too many requests|ENOSPC|EACCES|EPERM|EROFS|no space left|плейлиста|прямой эфир|отменена|защищен/i
async function media(action,data,send,signal){
 const {url}=mediaRequest(data)
 if(action==='download'&&!/^(best|mp3|flac|m4a|[1-9]\d{0,4})$/.test(String(data.code)))throw Error('Выберите качество заново.')
 let youtube=false
 try{youtubePage(url);youtube=true}catch{}
 let ids=['stable','nightly']
 if(youtube&&!data.useYoutubeProfile)ids.push('pytube')
 const mode=data.engine||'auto'
 if(mode!=='auto'){
  if(!ids.includes(mode))throw Error('PyTubeFix работает только с публичными HTTPS-ссылками на отдельные ролики YouTube. Выберите «Авто».')
  ids=[mode]
 }else if(data.useYoutubeProfile)ids=['stable']
 else if(action==='download'&&ids.includes(data.preferred))ids=[data.preferred,...ids.filter(x=>x!==data.preferred)]
 const attempts=[]
 for(const id of ids){
  signal.throwIfAborted()
  const {name,file}=drivers[id]
  const show=msg=>send(name+' · '+msg)
  show(attempts.length?'Переходим на резервный движок…':action==='download'?'Скачиваем…':'Проверяем ссылку…')
  try{
   const result=id==='pytube'?await tube(action,data,show,signal):await (action==='analyze'?analyze:download)(data,show,signal,file)
   return {...result,engine:id,engineName:name,attempts}
  }catch(e){
   if(signal.aborted||stopRetry.test(e.message)||ids.length===1)throw e
   attempts.push(name)
   if(id===ids.at(-1))throw Error('Не удалось выполнить задачу ('+attempts.join(', ')+'). '+reason(e))
  }
 }
}
function validLink(value){
 let u
 try{u=new URL(value)}catch{}
 if(!u||!['https:','http:'].includes(u.protocol)||u.username||u.password||u.href.length>8192)throw Error('Укажите обычную ссылку HTTP или HTTPS.')
 return u.href
}
// Only use an isolated Firefox profile for a single explicitly selected YouTube video.
// Normal requests never access browser state. Browser sign-in stays in Firefox.
function youtubePage(value){
 const u=new URL(validLink(value))
 if(u.protocol!=='https:'||u.port)throw Error('Для входа нужна обычная HTTPS-ссылка на видео YouTube.')
 let id=''
 if(u.hostname==='youtu.be')id=u.pathname.slice(1).replace(/\/$/,'')
 else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(u.hostname)){
  id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/)?.[1]
 }
 if(!id||!/^[A-Za-z0-9_-]{11}$/.test(id))throw Error('Укажите ссылку на один ролик YouTube.')
 return 'https://www.youtube.com/watch?v='+id
}
function youtubeProfile(){
 if(!win||!process.env.LOCALAPPDATA)throw Error('Отдельное окно входа доступно в Windows.')
 return path.join(process.env.LOCALAPPDATA,'VDL-Local','Firefox-YouTube')
}
async function openYoutube(data){
 const page=youtubePage(data.url)
 const profile=youtubeProfile()
 const program=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.ProgramW6432,path.join(process.env.LOCALAPPDATA,'Programs'),process.env.LOCALAPPDATA]
  .filter(Boolean).map(dir=>path.join(dir,'Mozilla Firefox','firefox.exe')).find(p=>existsSync(p))
 if(!program)throw Error('Firefox не найден. Для отдельного входа установите Firefox в стандартную папку. Обычная загрузка работает без него.')
 await mkdir(profile,{recursive:true})
 await new Promise((ok,fail)=>{
  const child=spawn(program,['-no-remote','-profile',profile,page],{stdio:'ignore',detached:true,shell:false})
  child.once('error',()=>fail(Error('Не удалось открыть отдельное окно Firefox.')))
  child.once('spawn',()=>{child.unref();ok()})
 })
 return {opened:true}
}
function mediaRequest(data){
 if(data.useYoutubeProfile!==true)return {url:validLink(data.url),options:ytOpts}
 const url=youtubePage(data.url)
 const profile=youtubeProfile()
 if(!existsSync(path.join(profile,'cookies.sqlite')))throw Error('Сначала откройте отдельное окно Firefox через VDL, войдите на YouTube и закройте это окно.')
 return {url,options:[...ytOpts,'--cookies-from-browser','firefox:'+profile]}
}

async function analyze(data,send,signal,engine){
 const {url,options}=mediaRequest(data)
 send('Получаем информацию о видео…')
 const result=await command(engine,[...options,'--dump-single-json','--skip-download','--',url],{signal,timeout:140000})
 let meta=JSON.parse(result)
 if(meta.entries){if(meta.entries.length!==1||!meta.entries[0]||meta._type==='playlist')throw Error('Укажите ссылку на один ролик вместо плейлиста.');meta=meta.entries[0]}
 if(meta.is_live)throw Error('Прямой эфир ещё идёт. Откройте запись после завершения.')
 if(meta.has_drm||meta.formats?.length&&meta.formats.every(x=>x.has_drm))throw Error('Видео защищено DRM.')
 const files=(meta.formats?.length?meta.formats:[meta]).filter(f=>!f.has_drm&&f.ext!=='mhtml'&&f.protocol!=='mhtml'&&(f.acodec!=='none'||f.vcodec!=='none'))
 if(!files.length)throw Error('Для этой ссылки нет доступного открытого медиапотока.')
 const heights=[...new Set(files.map(x=>x.height).filter(x=>Number.isInteger(x)&&x>0&&x<20000))].sort((a,b)=>b-a)
 const formats=[]
 if(files.some(x=>x.vcodec!=='none')){
  formats.push({label:'Лучшее качество · Авто',code:'best'})
  for(const height of heights)formats.push({label:height+'p · Видео',height,code:String(height)})
 }
 if(files.some(x=>x.acodec!=='none')){
  formats.push({label:'MP3 · Аудио 192 кбит/с',code:'mp3'},{label:'M4A · Аудио',code:'m4a'},{label:'FLAC · Аудио',code:'flac'})
 }
 if(!formats.length)throw Error('Нет подходящих звуковых или видеодорожек.')
 return {title:String(meta.title||'Видео').slice(0,320),duration:Math.floor(Number(meta.duration)||0),formats}
}
const prefPath=path.join(root,'vdl-settings.json')
let out=defaultOut
function absFolder(input){
 const clean=String(input??'').trim().replace(/^"(.*)"$/,'$1')
 if(!path.isAbsolute(clean)||/[\0\r\n]/.test(clean)||(win&&!/^[a-z]:[\\/]/i.test(clean)))throw Error('Введите полный путь к папке на диске, например D:\\Видео.')
 return path.normalize(clean)
}
function describeFolder(){
 return {folder:out,isDefault:path.relative(defaultOut,out)===''}
}
async function loadFolder(){
 try{
  const {folder}=JSON.parse(await readFile(prefPath,'utf8'))
  if(folder)out=absFolder(folder)
 }catch(e){if(e.code!=='ENOENT')console.warn('Не удалось прочитать vdl-settings.json. Выбрана папка Downloads.')}
}
async function ensureDir(dir){
 if(dir===defaultOut)await mkdir(dir,{recursive:true})
 const info=await stat(dir).catch(()=>null)
 if(!info?.isDirectory())throw Error('Папка недоступна. Подключите диск или выберите существующую папку.')
}
async function createTemp(dir){
 await ensureDir(dir)
 try{return await mkdtemp(path.join(dir,'.vdl-'))}
 catch{throw Error('В эту папку не удалось записать файл. Проверьте права и свободное место или выберите другую папку.')}
}
async function setFolder(input){
 const dir=absFolder(input)
 const probe=await createTemp(dir)
 await rm(probe,{recursive:true,force:true})
 const scratch=prefPath+'.'+randomBytes(8).toString('hex')+'.tmp'
 try{
  await writeFile(scratch,JSON.stringify({folder:path.relative(defaultOut,dir)===''?null:dir},null,2),{flag:'wx'})
  await rename(scratch,prefPath)
 }catch{
  throw Error('Не удалось сохранить выбор. Проверьте доступ на запись в папку VDL.')
 }finally{await rm(scratch,{force:true}).catch(()=>{})}
 out=dir
 return describeFolder()
}
async function pickFolder(signal){
 if(!win)throw Error('Укажите путь вручную в настройках.')
 const powershell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
 const script=[
  "$ErrorActionPreference='Stop'",
  "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
  "Add-Type -AssemblyName System.Windows.Forms",
  "[System.Windows.Forms.Application]::EnableVisualStyles()",
  "$owner = New-Object System.Windows.Forms.Form",
  "$owner.TopMost = $true",
  "$owner.ShowInTaskbar = $false",
  "$owner.Opacity = 0",
  "$owner.Show()",
  "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
  "$dialog.Description = 'VDL - Выберите папку для сохранения'",
  "$dialog.ShowNewFolderButton = $true",
  "if ([IO.Directory]::Exists($env:VDL_SELECTED_DIR)) { $dialog.SelectedPath = $env:VDL_SELECTED_DIR }",
  "try { if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) } } finally { $dialog.Dispose(); $owner.Dispose() }"
 ].join('\n')
 let picked
 try{
  picked=await command(powershell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',script],{
   timeout:600000,signal,env:{...process.env,VDL_SELECTED_DIR:out}
  })
 }catch{throw Error('Окно выбора не открылось. Вставьте путь к папке вручную в настройках VDL.')}
 if(!picked)return {...describeFolder(),cancelled:true}
 return setFolder(picked)
}

function safeStem(s){
 return String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,95).replace(/[. ]+$/,'').replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i,'_$1$2')||'VDL'
}
async function finish(file,title){
 const ext=path.extname(file).toLowerCase()
 if(!/^\.(?:mp4|m4v|webm|mov|mkv|avi|flv|ts|mpeg|mpg|mp3|m4a|wav|flac|ogg|aac|opus|oga|3gp|mka|weba|wma|wmv)$/.test(ext))throw Error('Источник вернул файл неподдерживаемого типа.')
 const info=await stat(file)
 if(!info.isFile()||!info.size)throw Error('Получен пустой файл.')
 const stem=safeStem(title)
 let name=stem+ext
 for(let i=2;existsSync(path.join(out,name));i++)name=stem+' ('+i+')'+ext
 await rename(file,path.join(out,name))
 return {name,size:info.size,folder:out}
}
async function inTemp(job){
 const dir=await createTemp(out)
 try{return await job(dir)}finally{await rm(dir,{recursive:true,force:true,maxRetries:4}).catch(()=>{})}
}
async function download(data,send,signal,engine){
 const {url,options}=mediaRequest(data),q=String(data.code),audioOnly=['m4a','mp3','flac'].includes(q)
 if(!audioOnly&&q!=='best'&&!/^[1-9]\d{0,4}$/.test(q))throw Error('Выберите качество заново.')
 const size=q==='best'?'':'[height<='+q+']'
 const selector=audioOnly?'bestaudio/best':'bestvideo'+size+'+bestaudio/best'+size+'/bestvideo'+size
 const args=[...options,'-f',selector,'--no-simulate','--newline','--progress','--progress-delta','0.4','--progress-template','download:VDL %(progress._percent_str)s %(progress._speed_str)s','--progress-template','postprocess:VDL Обработка файла…','--print','after_move:FILE %(filepath)s','-o','media.%(ext)s']
 if(audioOnly)args.push('-x','--audio-format',q,'--audio-quality','192K')
 else args.push('-S','res,vcodec:h264,acodec:aac','--merge-output-format','mp4/mkv')
 return inTemp(async dir=>{
  let actual
  await command(engine,[...args,'--',url],{dir,signal,timeout:86400000,line:s=>{
   if(s.startsWith('VDL '))send(s.slice(4).trim().replace(/\s+/g,' '))
   if(s.startsWith('FILE '))actual=path.resolve(dir,s.slice(5))
  }})
  if(!actual||path.dirname(actual)!==dir||!existsSync(actual))throw Error('Загрузчик не сообщил итоговый файл. Попробуйте другое качество.')
  return finish(actual,data.title||'VDL')
 })
}
async function convert(req,u,send,signal){
 const fmt=u.searchParams.get('format'),stem=u.searchParams.get('name')||'VDL'
 if(!audio.includes(fmt)&&!video.includes(fmt))throw Error('Неподдерживаемый формат.')
 return inTemp(async dir=>{
  const source=path.join(dir,'source'),dest=path.join(dir,'output.'+fmt)
  send('Принимаем файл…')
  await pipeline(req,createWriteStream(source,{flags:'wx'}),{signal})
  send('Конвертируем в '+fmt.toUpperCase()+'…')
  const codecs={mp4:['-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart'],webm:['-c:v','libvpx-vp9','-deadline','realtime','-c:a','libopus'],mkv:['-c:v','libx264','-preset','veryfast','-c:a','aac'],mov:['-c:v','libx264','-preset','veryfast','-c:a','aac'],avi:['-c:v','mpeg4','-q:v','4','-c:a','libmp3lame'],mp3:['-c:a','libmp3lame','-b:a','192k'],m4a:['-c:a','aac','-b:a','192k'],wav:['-c:a','pcm_s16le'],flac:['-c:a','flac'],ogg:['-c:a','libvorbis'],aac:['-c:a','aac']}
  await command(ff,['-nostdin','-hide_banner','-v','error','-protocol_whitelist','file,pipe','-i',source,...(audio.includes(fmt)?['-vn','-map','0:a:0']:['-map','0:v:0','-map','0:a:0?','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2']),...codecs[fmt],'-progress','pipe:1','-nostats',dest],{dir,signal,timeout:86400000,line:s=>{if(s.startsWith('out_time='))send('Конвертация · '+s.slice(9,17))}})
  return finish(dest,stem.replace(/\.[^.]+$/,''))
 })
}
async function body(req){
 let text=''
 req.setEncoding('utf8')
 for await(const part of req){text+=part;if(text.length>20000)throw Error('Слишком длинный запрос.')}
 return JSON.parse(text||'{}')
}
const types={'.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8'}
function openWindow(target){
 if(!win)return
 const p=spawn(path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe'),[target],{windowsHide:true,detached:true,stdio:'ignore'})
 p.on('error',()=>console.log(target));p.unref()
}
async function handle(req,res){
 const deny=code=>{res.writeHead(code);res.end()}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
 res.setHeader('Referrer-Policy','no-referrer')
 if('http://'+req.headers.host!==origin||!req.url.startsWith('/')||req.url.startsWith('//'))return deny(403)
 const u=new URL(req.url,origin), route=u.pathname
 if(req.method==='GET'){
  const name=route==='/'?'index.html':route.slice(1)
  if(!/^(?:index\.html|app\.js|style\.css|licenses\.txt|(?:logos\/)?[a-z]+\.svg)$/.test(name))return deny(404)
  const file=await readFile(path.join(web,name))
  res.setHeader('Content-Type',types[path.extname(name)])
  res.end(name==='index.html'?file.toString('utf8').replace('VDL_TOKEN',key):file);return
 }
 if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-vdl-token']!==key)return deny(403)
 if(!['/api/youtube-open','/api/status','/api/check','/api/update','/api/folder','/api/destination','/api/select-folder','/api/set-folder','/api/analyze','/api/download','/api/convert'].includes(route))return deny(404)
 res.setHeader('Content-Type','application/x-ndjson; charset=utf-8')
 const controller=new AbortController(),signal=controller.signal
 res.on('close',()=>{if(!res.writableEnded)controller.abort()})
 const write=obj=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(obj)+'\n')}
 const send=message=>write({message})
 const exclusive=['/api/select-folder','/api/set-folder','/api/update','/api/download','/api/analyze','/api/convert'].includes(route)
 if(exclusive&&working){write({error:'Дождитесь завершения текущей задачи.'});res.end();return}
 if(exclusive)working=true
 try{
  const data=route==='/api/convert'?null:await body(req)
  let result
  switch(route){
   case '/api/youtube-open':result=await openYoutube(data);break
   case '/api/status':case '/api/check':case '/api/update':result=await inventory(route.slice(5),send,signal);break
   case '/api/analyze':case '/api/download':result=await media(route.slice(5),data,send,signal);break
   case '/api/convert':result=await convert(req,u,send,signal);break
   case '/api/destination':result=describeFolder();break
   case '/api/select-folder':result=await pickFolder(signal);break
   case '/api/set-folder':result=await setFolder(data.reset===true?defaultOut:data.folder);break
   case '/api/folder':await ensureDir(out);openWindow(out);result=describeFolder();break
  }
  write({result})
 }catch(e){write({error:reason(e)})}
 finally{if(exclusive)working=false;res.end()}
}
const server=http.createServer((req,res)=>handle(req,res).catch(()=>{if(!res.headersSent)res.writeHead(404);res.end()}))
server.requestTimeout=0
await loadFolder()
if(out===defaultOut)await mkdir(out,{recursive:true})
for(const file of [ff,path.join(ffdir,win?'ffprobe.exe':'ffprobe')]){
 if(!existsSync(file)){console.error('Не найден файл '+file+'. Распакуйте архив полностью.');process.exit(1)}
}
const port=8766
server.on('error',e=>{
 if(e.code==='EADDRINUSE'){console.error('Порт 8766 занят. Если VDL уже запущен, откройте http://127.0.0.1:8766/ или закройте предыдущее окно.')}
 else console.error(e.message)
 process.exitCode=1
})
server.listen(port,host,()=>{
 origin='http://'+host+':'+port
 console.log('\nVDL Local  |  '+origin+'/\n\nПапка загрузок: '+out+'\nНе закрывайте это окно во время работы.\nДля остановки нажмите Ctrl+C.\n')
 if(!process.argv.includes('--no-browser'))openWindow(origin+'/')
})
function exit(){for(const p of running)kill(p);server.closeAllConnections();server.close();setTimeout(()=>process.exit(),1000).unref()}
process.once('SIGINT',exit);process.once('SIGTERM',exit)
