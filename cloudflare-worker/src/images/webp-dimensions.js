export function webpDimensions(input){
 const bytes=new Uint8Array(input),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const tag=at=>String.fromCharCode(...bytes.slice(at,at+4));
 if(bytes.length<20||tag(0)!=='RIFF'||tag(8)!=='WEBP'||view.getUint32(4,true)+8!==bytes.length)throw Error('Invalid WebP container');
 for(let at=12;at+8<=bytes.length;){
  const kind=tag(at),length=view.getUint32(at+4,true),start=at+8;if(start+length>bytes.length)throw Error('Truncated WebP');
  if(kind==='VP8X'&&length>=10){const n=p=>bytes[p]|bytes[p+1]<<8|bytes[p+2]<<16;return {width:n(start+4)+1,height:n(start+7)+1};}
  if(kind==='VP8 '&&length>=10&&bytes[start+3]===157&&bytes[start+4]===1&&bytes[start+5]===42)return {width:view.getUint16(start+6,true)&16383,height:view.getUint16(start+8,true)&16383};
  if(kind==='VP8L'&&length>=5&&bytes[start]===47){const packed=view.getUint32(start+1,true);return {width:(packed&16383)+1,height:((packed>>>14)&16383)+1};}
  at=start+length+(length&1);
 }
 throw Error('WebP dimensions unavailable');
}
