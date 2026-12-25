const key=document.querySelector('meta[name="vdl"]').content
export async function api(route,body={},show=()=>{},signal){
 let res
 try{
  res=await fetch('/api/'+route,{method:'POST',headers:{'X-VDL-Token':key,'Content-Type':body instanceof File?'application/octet-stream':'application/json'},body:body instanceof File?body:JSON.stringify(body),signal})
 }catch{throw Error('Нет соединения с VDL. Запустите START.cmd и обновите страницу.')}
 if(!res.ok)throw Error('Обновите страницу для подключения к локальному серверу VDL.')
 let buf=''
 const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
 while(true){
  const {done,value}=await reader.read()
  if(done)break
  buf+=value
  const lines=buf.split('\n')
  buf=lines.pop()
  for(const s of lines){
   if(!s.trim())continue
   const m=JSON.parse(s)
   if(m.message)show(m.message)
   if(m.error)throw Error(m.error)
   if(m.result)return m.result
  }
 }
 throw Error('Связь с VDL прервана. Проверьте окно программы.')
}
