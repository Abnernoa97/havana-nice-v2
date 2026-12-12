// Best-effort exact-byte retention of the page the musician is actually reading.
// The direct PageFlip image is always rendered first; no queue, no new engine,
// no re-encoding and no downloads of the entire magazine at startup.
import {useEffect,useRef,type RefObject} from 'react';
import {bookMediaUrl,type BookPage} from '@havana/shared';
import {readRetainedMedia,retainPrivateMedia,validRetainedMedia,type RetainedMedia} from '../../services/retained-media-cache';
function descriptor(page:BookPage|undefined):RetainedMedia|null{
 if(!page?.published||!page.mediaVersion||typeof page.readerSizeBytes!=='number'||!page.readerMimeType)return null;
 const url=bookMediaUrl(page.url);
 if(!url)return null;
 const media:RetainedMedia={kind:'book',key:page.id+':'+page.mediaVersion,url,size:page.readerSizeBytes,mime:page.readerMimeType};
 return validRetainedMedia(media)?media:null;
}
export function useRetainedBookPage(token:string|undefined,page:BookPage|undefined,cover:boolean,mount:RefObject<HTMLDivElement|null>){
 const urls=useRef(new Map<string,string>());
 const media=descriptor(page);
 const id=page?.id,version=page?.mediaVersion,key=media?.key;
 useEffect(()=>()=>{for(const url of urls.current.values())URL.revokeObjectURL(url);urls.current.clear();},[token]);
 useEffect(()=>{
  if(!token||!media||!id||!key||document.hidden)return;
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
     if(img.src===url&&img.dataset.bookVersion===version)img.src=media!.url;
    };
    img.addEventListener('error',onError,{once:true});
    img.src=url;
   }
  };
  const retain=()=>{
   if(timer!==undefined||!current()||!navigator.onLine||!images().some(img=>img.complete&&img.naturalWidth>0))return;
   timer=setTimeout(()=>{
    if(current()&&navigator.onLine&&images().some(img=>img.complete&&img.naturalWidth>0))void retainPrivateMedia(token,media,controller.signal);
   },2000);
  };
  const onLoad=()=>retain();
  const hide=()=>{if(document.hidden)controller.abort();};
  document.addEventListener('visibilitychange',hide);
  void (async()=>{
   const known=urls.current.get(key);
   if(known){restore(known);return;}
   // Keep the Blob working set small. Never revoke a URL still used by a leaf.
   const blob=urls.current.size<4?await readRetainedMedia(token,media,controller.signal):null;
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
