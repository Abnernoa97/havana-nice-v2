// Reuse a decoded image when only its short-lived access link changes.
// No additional downloads, no compression, no persistent capability storage.
type ImageTarget={src:string;complete:boolean;naturalWidth:number;dataset:DOMStringMap;addEventListener:(type:string,listener:()=>void,options?:AddEventListenerOptions)=>void};
const recovery=new WeakMap<ImageTarget,{url:string;version:string}>();
const installed=new WeakSet<ImageTarget>();
export function syncBookImage(img:ImageTarget,next:string|null,version?:string){
 if(!next)return;
 const known=typeof version==='string'&&/^[a-f0-9]{64}$/.test(version)?version:'';
 const prior=img.dataset.bookVersion||'';
 if(known&&prior===known&&img.complete&&img.naturalWidth>0){
  // The next capability stays in the mounted image's in-memory recovery state.
  // Do not repaint an already decoded leaf on a periodic grant renewal.
  recovery.set(img,{url:next,version:known});
  if(!installed.has(img)){
   installed.add(img);
   img.addEventListener('error',()=>{
    const latest=recovery.get(img);
    if(latest&&img.dataset.bookVersion===latest.version&&img.src!==latest.url)img.src=latest.url;
   });
  }
  return;
 }
 recovery.delete(img);
 if(known)img.dataset.bookVersion=known;else delete img.dataset.bookVersion;
 if(img.src!==next)img.src=next;
}
