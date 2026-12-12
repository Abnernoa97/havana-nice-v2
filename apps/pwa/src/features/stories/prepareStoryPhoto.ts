// Stories are independent of the permanent square member avatar.
// Keep the original photo geometry, like the native Android JPEG path.
// Never bake a second (cover/blurred) copy into the uploaded photo.
const MAX_WIDTH=720,MAX_HEIGHT=2560;
export async function prepareStoryPhoto(input:File):Promise<Blob>{
 if(!input.type.startsWith('image/'))throw new Error('Elige una fotografía para el estado.');
 if(input.size>25*1024*1024)throw new Error('La fotografía original es demasiado grande.');
 const url=URL.createObjectURL(input);
 let canvas:HTMLCanvasElement|undefined;
 try{
  const img=new Image();
  img.src=url;
  await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw new Error('No se pudo leer la foto.');
  const scale=Math.min(1,MAX_WIDTH/img.naturalWidth,MAX_HEIGHT/img.naturalHeight);
  canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('No se pudo preparar la fotografía.');
  // JPEG is opaque: use one uniform matte only for transparent source pixels.
  // The viewers already own contain/centering and their background separately.
  ctx.fillStyle='#0b100d';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const output=canvas;
  const encode=(quality:number)=>new Promise<Blob>((resolve,reject)=>{
   output.toBlob(blob=>blob?resolve(blob):reject(Error('No se pudo preparar el estado.')),
    'image/jpeg',quality);
  });
  let photo=await encode(0.74);
  for(const quality of [0.63,0.53,0.44]){
   if(photo.size<=450_000)break;
   photo=await encode(quality);
  }
  if(!photo.size||photo.size>1_500_000)throw new Error('La imagen supera 1.5 MB.');
  return photo;
 }finally{
  if(canvas){canvas.width=0;canvas.height=0;}
  URL.revokeObjectURL(url);
 }
}
