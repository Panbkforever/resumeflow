export async function api<T=any>(path:string, options:RequestInit={}):Promise<T>{
  const isForm = options.body instanceof FormData;
  const response = await fetch('/api'+path,{credentials:'same-origin',...options,headers:{...(!isForm && options.body ? {'Content-Type':'application/json'} : {}),...options.headers}});
  if(!response.ok){
    let message='请求失败，请稍后重试';
    try{const data=await response.json();message=typeof data.detail==='string'?data.detail:Array.isArray(data.detail)?data.detail.map((d:any)=>`${d.loc?.slice(-1)[0] || ''}：${d.msg}`).join('；'):message;}catch{}
    if(response.status===401 && !path.startsWith('/auth/'))window.dispatchEvent(new Event('rf:unauthorized'));
    throw new Error(message);
  }
  return response.json();
}
export const json = (method:string,body:unknown):RequestInit => ({method,body:JSON.stringify(body)});
export const formatDate=(value:string)=>new Date(value).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'});
export const fullDate=(value:string)=>new Date(value).toLocaleString('zh-CN');
export const formatSize=(n:number)=>n>1048576?`${(n/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(n/1024))} KB`;
