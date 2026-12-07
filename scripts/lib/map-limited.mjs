// Preserve input order and settle every active operation before throwing.
export async function mapLimited(values,limit,mapper) {
 if(!Number.isInteger(limit)||limit<1)throw Error('Concurrency must be a positive integer');
 const output=new Array(values.length);let cursor=0,failure;
 await Promise.all(Array.from({length:Math.min(limit,values.length)},async()=>{
  while(!failure&&cursor<values.length){const index=cursor++;try{output[index]=await mapper(values[index],index);}catch(error){failure||=error;}}
 }));
 if(failure)throw failure;return output;
}
