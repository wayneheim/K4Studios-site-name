import {useEffect,useState} from 'react';
const defaultLanding='/Galleries/Painterly-Fine-Art-Photography/Facing-History/Wild-West';
const slugFor=title=>title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
async function request(action,body,path){
  const query=new URLSearchParams({action,...(path?{path}:{})});
  const response=await fetch('/.netlify/functions/createExpedition?'+query,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  let result;try{result=await response.json();}catch{throw new Error('The conversion service returned an invalid response. Reload this page and try again.');}
  if(!response.ok)throw Object.assign(new Error(result.error||'The conversion could not finish.'),{code:result.code,missingCount:result.missingCount});
  return result;
}
export default function ExpeditionConverter(){
  const [options,setOptions]=useState(null),[source,setSource]=useState(''),[details,setDetails]=useState(null);
  const [form,setForm]=useState({title:'',slug:'',year:'',galleryUrl:'',graduationHref:defaultLanding,description:''});
  const [slugEdited,setSlugEdited]=useState(false),[busy,setBusy]=useState('Loading'),[error,setError]=useState('');
  const [created,setCreated]=useState(null);
  useEffect(()=>{
    let stopped=false;
    request('options').then(data=>{
      if(stopped)return;setOptions(data);
      const selected=new URL(window.location.href).searchParams.get('source')?.replace(/^\//,'');
      setSource(data.sources.find(item=>item.path===selected)?.path||data.sources.find(item=>!item.registered)?.path||data.sources[0]?.path||'');
    }).catch(e=>{if(!stopped)setError(e.message);}).finally(()=>{if(!stopped)setBusy('');});
    return()=>{stopped=true;};
  },[]);
  useEffect(()=>{
    if(!source)return;let stopped=false;setBusy('Loading source');setError('');setCreated(null);setDetails(null);
    request('source',null,source).then(data=>{
      if(stopped)return;setDetails(data);setSlugEdited(false);
      setForm({title:data.title,slug:slugFor(data.title),year:data.year,galleryUrl:data.galleryUrl,graduationHref:defaultLanding,description:''});
    }).catch(e=>{if(!stopped)setError(e.message);}).finally(()=>{if(!stopped)setBusy('');});
    return()=>{stopped=true;};
  },[source]);
  function update(field,value){
    setCreated(null);
    if(field==='slug')setSlugEdited(true);
    setForm(previous=>({...previous,[field]:value,...(field==='title'&&!slugEdited?{slug:slugFor(value)}:{})}));
  }
  async function create(event){
    event.preventDefault();
    if(busy||created)return;
    setBusy('Scanning');setError('');
    try{
      const input={...form,sourceDataset:source};
      let scan;
      try{scan=await request('preview',input);}
      catch(e){
        if(e.code!=='MISSING_IMAGE_URLS')throw e;
        if(!window.confirm(`${e.missingCount} image(s) have missing display URLs. Would you like to use the SmugMug API to fetch the missing URLs and continue?\n\nNo image files will be downloaded or master scrape records changed.`))return;
        input.allowApiFetch=true;
        setBusy('Fetching missing URLs');
        scan=await request('preview',input);
      }
      setBusy('Creating');
      setCreated(await request('create',{...input,previewToken:scan.previewToken}));
    }catch(e){setError(e.message);}finally{setBusy('');}
  }
  const field='w-full rounded border border-stone-400 bg-white px-3 py-2 text-stone-900';
  return <main className="mx-auto max-w-5xl p-6 text-stone-900">
    <h1 className="mb-3 text-3xl font-semibold">Create Expedition</h1>
    <p className="mb-5 text-sm text-stone-600">Convert a saved master scrape into an Expedition listing. The master stays intact. Images already in live collections receive the Released badge and collection link.</p>
    {error&&<p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}
    <form onSubmit={create}>
      <fieldset disabled={!!busy||!!created} className="space-y-5 disabled:opacity-70">
        <label className="block font-semibold">1. Source scrape
          <select aria-label="Source scrape" className={field+' mt-2'} value={source} onChange={e=>setSource(e.target.value)}>
            <option value="">Choose a master scrape</option>
            {options?.sources.map(item=><option key={item.path} value={item.path}>{item.label}{item.registered?' — already an Expedition':''}</option>)}
          </select>
        </label>
        {details&&<p className="text-sm text-stone-600">{details.total} images in the saved scrape.</p>}
        {details?.registered&&<p role="status" className="rounded border border-amber-300 bg-amber-50 p-3">This scrape already has an Expedition: <a className="underline" href={'/Other/Expeditions/'+details.registered.slug}>{details.registered.title}</a>. Choose another scrape to create a new listing.</p>}
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <label className="block font-semibold">2. Expedition title<input aria-label="Expedition title" className={field+' mt-2'} required maxLength={150} value={form.title} onChange={e=>update('title',e.target.value)} /></label>
          <label className="block font-semibold">Year<input aria-label="Expedition year" className={field+' mt-2'} type="number" required min="1900" max="2100" value={form.year} onChange={e=>update('year',e.target.value)} /></label>
        </div>
        <label className="block font-semibold">Page address<input aria-label="Page address" className={field+' mt-2'} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={100} value={form.slug} onChange={e=>update('slug',e.target.value)} /><span className="mt-1 block break-all text-xs font-normal text-stone-500">/Other/Expeditions/{form.slug||'[page-address]'}</span></label>
        <label className="block font-semibold">Source SmugMug gallery URL<input aria-label="Source SmugMug gallery URL" className={field+' mt-2'} type="url" required value={form.galleryUrl} onChange={e=>update('galleryUrl',e.target.value)} /><span className="mt-1 block text-xs font-normal text-stone-500">Filled from the saved image URLs when available. Confirm this is the correct source gallery for print fulfillment.</span></label>
        <label className="block font-semibold">3. Graduated images link to
          <select aria-label="Graduation landing page" className={field+' mt-2'} required value={form.graduationHref} onChange={e=>update('graduationHref',e.target.value)}>
            <option value="">Choose a gallery landing page</option>
            {options?.landings.map(item=><option key={item.href} value={item.href}>{item.label}</option>)}
          </select>
        </label>
        <label className="block font-semibold">Listing description (optional)<textarea aria-label="Listing description" className={field+' mt-2'} rows={3} maxLength={1000} value={form.description} onChange={e=>update('description',e.target.value)} /></label>
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">Automatic SmugMug refresh integration is pending for new conversions. Until enabled, new source photos appear after another site build and publish.</p>
        <button type="submit" disabled={!details||!!details.registered||!source} className="rounded bg-stone-800 px-5 py-3 font-semibold text-white disabled:opacity-50">Create Expedition listing</button>
      </fieldset>
    </form>
    {busy&&<p role="status" className="mt-4">{busy}…</p>}
    {created&&<section role="status" className="mt-6 rounded border border-green-400 bg-green-50 p-5">
      <h2 className="text-xl font-semibold">Expedition created: {created.title}</h2>
      <p className="mt-3 text-lg"><strong>{created.total}</strong> images in gallery · <strong>{created.graduated}</strong> graduated</p>
      <p className="mt-2 text-sm">{created.notice}</p>
      <a className="mt-4 inline-block font-semibold underline" target="_blank" rel="noopener noreferrer" href={created.path}>Open Expedition →</a>
      <button type="button" className="mt-4 block underline" onClick={()=>window.location.reload()}>Convert another scrape</button>
    </section>}
  </main>;
}
