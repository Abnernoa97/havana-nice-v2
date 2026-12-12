import {useCallback,useEffect,useRef,useState} from 'react';
import {BOOK_GRANT_RENEW_MS,getBookPages,BookApiError,type BookPage} from '@havana/shared';
import BookReader from './BookReader';
import {pwaCatalogCache} from '../../services/member-catalog-cache';
import {clearRetainedMedia} from '../../services/retained-media-cache';

export default function MemberBook({token,tick=0}:{token:string;tick?:number}){
 const [pages,setPages]=useState<BookPage[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [offline,setOffline]=useState(false);
 const version=useRef(0);
 const refresh=useCallback(async()=>{
  const id=++version.current;
  try{
   const result=await pwaCatalogCache.loader<BookPage[]>(token,'book')(async()=>{
    if(!navigator.onLine)throw new TypeError('offline');
    return getBookPages(token);
   },()=>{},()=>id===version.current);
   if(id===version.current){setPages(result.data);setOffline(result.offline);setError('');}
  }catch(e){
   if(id===version.current){
    if(e instanceof BookApiError&&(e.status===401||e.status===403)){
     setPages([]);setOffline(false);void clearRetainedMedia(token);
    }
    setError(e instanceof Error?e.message:'No se pudo abrir el libro.');
   }
  }finally{if(id===version.current)setLoading(false);}
 },[token]);
 useEffect(()=>{
  void refresh();
  const resume=()=>{if(!document.hidden)void refresh();};
  window.addEventListener('online',resume);
  document.addEventListener('visibilitychange',resume);
  return()=>{version.current++;window.removeEventListener('online',resume);
   document.removeEventListener('visibilitychange',resume);};
 },[refresh,tick]);
 useEffect(()=>{setPages([]);setLoading(true);setError('');setOffline(false);},[token]);
 // One renewal ahead of the Worker's expiring R2 grants. The magazine stays
 // mounted, so a long reading session never flashes blank after ten minutes.
 useEffect(()=>{
  if(!pages.length)return;
  const timer=window.setTimeout(()=>{
   if(!document.hidden&&navigator.onLine)void refresh();
  },BOOK_GRANT_RENEW_MS);
  return()=>window.clearTimeout(timer);
 },[pages,refresh]);
 return <section aria-label="BOOK HAVANA NICE">
  {offline?<p role="status">Sin conexión · solo las páginas guardadas están disponibles.</p>:null}
  {error?<p className="hn-book-admin-error" role="alert">{error}</p>:null}
  {loading?<p className="hn-family-empty">Preparando la revista…</p>:<BookReader key={token} pages={pages} showModeSwitch={false} memberToken={token}/>}
 </section>;
}
