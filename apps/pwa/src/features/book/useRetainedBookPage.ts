// Best-effort exact-byte retention of the page the musician is actually reading.
// The direct PageFlip image is always rendered first; no queue, no new engine,
// no re-encoding and no downloads of the entire magazine at startup.
import {useEffect,useRef,type RefObject} from 'react';
import {bookMediaUrl,type BookPage} from '@havana/shared';
import {readRetainedMediaByIdentity,retainPrivateMedia,validRetainedMedia,type RetainedMedia,type RetainedMediaIdentity} from '../../services/retained-media-cache';
function descriptor(page:BookPage|undefined):RetainedMediaIdentity|null{
 if(!page?.published||!page.mediaVersion||typeof page.readerSizeBytes!=='number'||!page.readerMimeType)return null;
 return {kind:'book',key:page.id+':'+page.mediaVersion,size:page.readerSizeBytes,mime:page.readerMimeType};
}
export function useRetainedBookPage(token:string|undefined,page:BookPage|undefined,cover:boolean,mount:RefObject<HTMLDivElement|null>){
 const urls=useRef(new Map<string,string>());
 const identity=descriptor(page),remote=bookMediaUrl(page?.url);
 const candidate:RetainedMedia|null=identity&&remote?{...identity,url:remote}:null;
 const media=candidate&&validRetainedMedia(candidate)?candidate:null;
 const id=page?.id,version=page?.mediaVersion,key=identity?identity.key+':'+identity.size+':'+identity.mime:undefined;
 useEffect(()=>()=>{for(const url of urls.current.values())URL.revokeObjectURL(url);urls.current.clear();},[token]);
 useEffect(()=>{
  if(!token||!identity||!id||!key||document.hidden)return;
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const mounted=mount.current;if(!mounted)return;
  const root:HTMLDivElement=mounted;
  const current=()=>!controller.signal.aborted&&!document.hidden&&mount.current===root;
  function images(){
   return Array.from(root.querySelectorAll<HTMLImageElement>(cover?'img[data-book-cover]':'img[data-book-id]')).filter(img=>
    img.dataset.bookVersion===version&&(cover||img.dataset.bookId===id));
  }
  const restore=(url:string)=>{
   if(!current())return;
   for(const img of images()){
    if(img.complete&&img.naturalWidth>0)continue;
    const onError=()=>{
     if(img.src===url&&img.dataset.bookVersion===version){if(media)img.src=media.url;else img.removeAttribute('src');}
    };
    img.addEventListener('error',onError,{once:true});
    img.src=url;
   }
  };
  const retain=()=>{
   if(!media||timer!==undefined||!current()||!navigator.onLine||!images().some(img=>img.complete&&img.naturalWidth>0))return;
   timer=setTimeout(()=>{
    if(media&&current()&&navigator.onLine&&images().some(img=>img.complete&&img.naturalWidth>0))void retainPrivateMedia(token,media,controller.signal);
   },2000);
  };
  const onLoad=()=>retain();
  const hide=()=>{if(document.hidden)controller.abort();};
  document.addEventListener('visibilitychange',hide);
  void (async()=>{
   const known=urls.current.get(key);
   if(known){urls.current.delete(key);urls.current.set(key,known);restore(known);return;}
   // Keep the Blob working set small. Never revoke a URL still used by a leaf.
   // On a cold offline read, release the oldest off-screen Blob so all retained
   // pages remain reachable without keeping the entire book in memory.
   if(!media&&urls.current.size>=4){
    const oldest=urls.current.entries().next().value;
    if(oldest){const [oldKey,oldUrl]=oldest;
     for(const img of root.querySelectorAll<HTMLImageElement>('img[data-book-id],img[data-book-cover]'))if(img.src===oldUrl)img.removeAttribute('src');
     URL.revokeObjectURL(oldUrl);urls.current.delete(oldKey);
    }
   }
   const blob=urls.current.size<4?await readRetainedMediaByIdentity(token,identity,controller.signal):null;
   if(!current())return;
   if(blob){
    if(images().some(img=>!img.complete||img.naturalWidth===0)){
     const url=URL.createObjectURL(blob);urls.current.set(key,url);restore(url);
    }
    return;
   }
   root.addEventListener('load',onLoad,true);retain();
  })().catch(()=>{});
  return()=>{controller.abort();if(timer!==undefined)clearTimeout(timer);root.removeEventListener('load',onLoad,true);document.removeEventListener('visibilitychange',hide);};
 },[token,key,media?.url,cover,mount]);
}
