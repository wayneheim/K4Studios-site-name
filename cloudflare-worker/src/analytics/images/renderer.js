export function renderImageManagerControl() {
  return String.raw`<style>
  .image-manager-button{display:inline-flex;gap:9px;align-items:center;font:600 14px/1.45 system-ui}
  .image-manager-button[data-due="true"]{border-color:#d8b46a;color:#edcb8d}
  .image-manager-button[data-attention="true"]{background:#851e37;border:2px solid #ff7697;color:#fff;box-shadow:0 0 0 2px #e43d661f}
  .image-manager-button[data-attention="true"] #image-manager-badge{background:#fff;color:#851e37;border-radius:5px;padding:2px 7px;font-weight:800}
  .image-manager-dialog{box-sizing:border-box;color:#eef3f8;background:#121a22;border:1px solid #4b5e70;border-radius:16px;width:min(840px,calc(100vw - 28px));max-width:calc(100vw - 28px);max-height:90vh;padding:0;font:15px/1.5 system-ui;overflow:auto;overscroll-behavior:contain;color-scheme:dark}
  .image-manager-dialog *{box-sizing:border-box}
  .image-manager-dialog::backdrop{background:#000b}
  .image-manager-dialog .im-header{display:flex;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:18px;padding:20px 24px;border-bottom:1px solid #354453;background:#17232e;position:sticky;top:0;z-index:2}
  .image-manager-dialog .im-header>div{min-width:0;flex:1}
  .image-manager-dialog .im-header h2{margin:0;color:#fff;font:750 25px/1.2 system-ui}
  .image-manager-dialog .im-header p{margin:5px 0 0;color:#b8c9d9;font-size:13px}
  .image-manager-dialog .im-close{display:flex;align-items:center;justify-content:center;flex:none;width:42px;height:42px;padding:0;border:1px solid #738598;border-radius:50%;background:#243443;color:#fff;cursor:pointer}
  .image-manager-dialog .im-body{padding:20px 24px 24px;display:grid;gap:16px}
  .image-manager-dialog h3{margin:0;color:#fff;font:700 18px/1.3 system-ui}
  .image-manager-dialog p{margin:6px 0;font-size:14px}
  .image-manager-dialog .im-muted{color:#b2c1ce}
  .image-manager-dialog .im-counters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
  .image-manager-dialog .im-counter{margin:0;padding:14px 16px;text-align:left;border:1px solid #466077;border-radius:10px;background:#1c2b38;color:#dce8f3;min-width:0;font:600 13px/1.4 system-ui}
  .image-manager-dialog .im-counter strong{display:block;margin-top:3px;font:800 30px/1.15 system-ui;letter-spacing:-.03em;color:#fff}
  .image-manager-dialog .im-ready{border-color:#39775d;background:#152e25;color:#a9e9c8}
  .image-manager-dialog .im-hold{cursor:pointer}
  .image-manager-dialog .im-hold[data-attention="true"]{border:2px solid #ff7697;background:#491c2b;color:#ffd7e1}
  .image-manager-dialog .im-hold:disabled{cursor:default}
  .image-manager-dialog .im-panel{border:1px solid #405568;border-radius:11px;padding:18px;background:#1a2631;min-width:0}
  .image-manager-dialog .im-attention{border:2px solid #ff7697;background:#341b27}
  .image-manager-dialog .im-attention h3{color:#ffd9e3}
  .image-manager-dialog .im-hold-item{display:grid;grid-template-columns:70px minmax(0,1fr);gap:14px;margin-top:14px;padding-top:14px;border-top:1px solid #814358}
  .image-manager-dialog .im-hold-item img{width:70px;height:84px;object-fit:contain;background:#1c1219;border-radius:6px}
  .image-manager-dialog .im-hold-item strong{font-size:15px;color:#fff;overflow-wrap:anywhere}
  .image-manager-dialog .im-hold-item .im-path{font-size:12px;color:#e1b9c5;overflow-wrap:anywhere}
  .image-manager-dialog .im-task{border:2px solid #62b3ff;background:#142b40}
  .image-manager-dialog .im-task h3{font-size:20px}
  .image-manager-dialog label{display:block;margin:18px 0 7px;font-size:14px;font-weight:700;color:#fff}
  .image-manager-dialog select{width:100%;min-width:0;padding:12px;border:1px solid #8299ae;border-radius:7px;background:#0e1d2b;color:#fff;font:15px system-ui;min-height:46px}
  .image-manager-dialog button,.image-manager-dialog .im-link{font-family:system-ui;min-height:42px;cursor:pointer}
  .image-manager-dialog .im-primary{display:block;margin-top:14px;width:100%;padding:13px 18px;border:1px solid #a8d5ff;border-radius:8px;background:#7bc2ff;color:#071b2d;font-size:16px;font-weight:800}
  .image-manager-dialog .im-primary:hover:enabled{background:#a8d8ff}
  .image-manager-dialog .im-primary:disabled{background:#2c455b;border-color:#4c647a;color:#b2c1ce;cursor:default}
  .image-manager-dialog .im-secondary,.image-manager-dialog .im-link{display:inline-flex;align-items:center;justify-content:center;padding:9px 13px;border:1px solid #8298ab;border-radius:7px;background:#2a3b4b;color:#fff;font-size:14px;font-weight:650;text-decoration:none}
  .image-manager-dialog .im-secondary:disabled{color:#a8b8c6;border-color:#4d5e6b;cursor:default}
  .image-manager-dialog .im-attention .im-secondary{background:#76243f;border-color:#ff98b3}
  .image-manager-dialog .im-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
  .image-manager-dialog .im-message{margin:12px 0 0;padding:11px 13px;background:#163d30;border:1px solid #4caa81;border-radius:7px;color:#d8ffeb;font-weight:600;overflow-wrap:anywhere}
  .image-manager-dialog .im-message[data-error="true"]{background:#481d29;border-color:#ff7697;color:#ffe1e8}
  .image-manager-dialog .im-foot-status{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;color:#a9d9bc;font-size:12px;margin:0}
  .image-manager-dialog .im-foot-status [data-offline="true"]{color:#ffcf81}
  .image-manager-dialog .im-details{border:1px solid #405568;border-radius:10px;background:#19232d;overflow:hidden}
  .image-manager-dialog .im-details>summary{padding:15px 18px;cursor:pointer;font-weight:700;color:#edf4fa;list-style:none;display:flex;align-items:center;gap:10px}
  .image-manager-dialog .im-details>summary::before{content:'+';font-size:22px;color:#91b5d5;width:17px}
  .image-manager-dialog .im-details[open]>summary::before{content:'−'}
  .image-manager-dialog .im-details>summary::-webkit-details-marker{display:none}
  .image-manager-dialog .im-details .im-detail-body{padding:0 18px 18px}
  .image-manager-dialog .im-summary-note{font-size:12px;font-weight:400;color:#adbfce;margin-left:auto}
  .image-manager-dialog .im-budget{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:14px 0}
  .image-manager-dialog .im-budget>div{padding:12px;background:#101c27;border:1px solid #3e566c;border-radius:8px;min-width:0}
  .image-manager-dialog .im-budget dt{font-size:12px;color:#b6c9d9}
  .image-manager-dialog .im-budget dd{margin:5px 0 0;color:#fff;font-size:25px;font-weight:750;overflow-wrap:anywhere}
  .image-manager-dialog .im-review{border-left:4px solid #d8b46a}
  .image-manager-dialog .im-review .im-secondary{margin-top:10px;border-color:#d8b46a;background:#443a23;color:#fff0c6}
  .image-manager-dialog .im-review-title{display:flex;gap:12px;justify-content:space-between;align-items:center;flex-wrap:wrap}
  .image-manager-dialog .im-tag{padding:3px 9px;border:1px solid #8d7543;border-radius:5px;color:#ffe1a1;background:#3b321f;font-size:12px;font-weight:700}
  .image-manager-dialog .im-jobs{list-style:none;padding:0;margin:0;display:grid;gap:9px}
  .image-manager-dialog .im-jobs li{margin:0;padding:11px 12px;border:1px solid #354959;border-radius:7px;background:#14202a;overflow-wrap:anywhere}
  .image-manager-dialog .im-job-heading{display:flex;justify-content:space-between;gap:12px;align-items:start}
  .image-manager-dialog .im-job-heading strong{font-size:13px;font-weight:650}
  .image-manager-dialog .im-job-state{font-size:11px;white-space:nowrap;padding:2px 7px;border-radius:4px;background:#214632;color:#b7f2cc}
  .image-manager-dialog .im-job-state[data-state="failed"]{background:#542538;color:#ffd5e0}
  .image-manager-dialog .im-job-state[data-state="queued"],.image-manager-dialog .im-job-state[data-state="running"]{background:#4a3e20;color:#ffe0a0}
  .image-manager-dialog .im-jobs p{font-size:12px;color:#b3c4d2;margin:6px 0 0}
  .image-manager-dialog :is(button,a,summary,select):focus-visible{outline:3px solid #ffe19b;outline-offset:3px}
  .image-manager-dialog [hidden]{display:none!important}
  @media(max-width:540px){.image-manager-dialog{width:calc(100vw - 16px);max-height:94vh}.image-manager-dialog .im-header{padding:16px}.image-manager-dialog .im-header h2{font-size:22px}.image-manager-dialog .im-body{padding:14px;gap:12px}.image-manager-dialog .im-panel{padding:14px}.image-manager-dialog .im-counters{gap:7px}.image-manager-dialog .im-counter{padding:10px;font-size:11px}.image-manager-dialog .im-counter strong{font-size:25px}.image-manager-dialog .im-budget{grid-template-columns:1fr}.image-manager-dialog .im-budget>div{display:flex;align-items:center;justify-content:space-between;gap:10px}.image-manager-dialog .im-budget dd{margin:0;font-size:23px}.image-manager-dialog .im-summary-note{display:none}.image-manager-dialog .im-hold-item{grid-template-columns:54px minmax(0,1fr);gap:10px}.image-manager-dialog .im-hold-item img{width:54px;height:68px}}
  </style>
  <button class="image-manager-button" id="image-manager-open" type="button" aria-haspopup="dialog">Image Manager <span id="image-manager-badge" aria-live="polite"></span></button>
  <dialog class="image-manager-dialog" id="image-manager-dialog" aria-labelledby="image-manager-title">
    <header class="im-header"><div><h2 id="image-manager-title">Image Manager</h2><p>Check edited photos and see what needs attention.</p></div><button class="im-close" id="image-manager-close" type="button" aria-label="Close Image Manager" title="Close Image Manager"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8.5 8.5 7 7m0-7-7 7"/></svg></button></header>
    <div class="im-body">
      <div class="im-counters" id="image-manager-progress" aria-live="polite">
        <div class="im-counter im-ready">Images ready<strong id="image-manager-ready">—</strong></div>
        <div class="im-counter">Images waiting<strong id="image-manager-waiting">—</strong></div>
        <button class="im-counter im-hold" id="image-manager-hold" type="button" aria-controls="image-manager-attention" disabled>Images needing attention<strong id="image-manager-held">—</strong></button>
      </div>
      <section class="im-panel im-attention" id="image-manager-attention" aria-labelledby="image-manager-attention-title" tabindex="-1" hidden>
        <h3 id="image-manager-attention-title">Images needing attention</h3><p class="im-muted">Review preparation holds and missing delivery files here.</p><div id="image-manager-holds"></div>
      </section>
      <section class="im-panel im-task" aria-labelledby="image-manager-scan-title">
        <h3 id="image-manager-scan-title">Updated photos on SmugMug?</h3>
        <p class="im-muted">Choose the gallery you edited. Scan checks for replacements and automatically rebuilds changed images.</p>
        <label for="image-manager-gallery">1. Choose the gallery you edited</label><select id="image-manager-gallery"><option value="">Choose a gallery…</option></select>
        <button class="im-primary" id="image-manager-scan" type="button" disabled>2. Scan selected gallery</button>
        <p class="im-muted" id="image-manager-scan-date">Choose a gallery to enable scanning.</p>
        <p class="im-message" id="image-manager-message" role="status" aria-live="polite" hidden></p>
      </section>
      <p class="im-foot-status"><span id="image-manager-runner">Checking converter…</span><span id="image-manager-budget-brief"></span></p>
      <details class="im-details" id="image-manager-prepare"><summary>Prepare missing images<span class="im-summary-note">Optional · usually happens automatically</span></summary><div class="im-detail-body">
        <p class="im-muted">Normally, a real chapter view starts preparation. Use this to prepare an entire selected gallery ahead of visits.</p>
        <dl class="im-budget"><div><dt id="image-manager-remaining-label">Free conversions left</dt><dd id="image-manager-remaining">—</dd></div><div><dt>Selected gallery needs</dt><dd id="image-manager-estimate">—</dd></div><div><dt>Left after preparation</dt><dd id="image-manager-projected">—</dd></div></dl>
        <p class="im-muted" id="image-manager-batch-help">Choose a gallery above first.</p><button class="im-secondary" id="image-manager-batch" type="button" disabled>Prepare selected gallery</button>
        <details><summary>Conversion settings and limits</summary><p class="im-muted" id="image-manager-budget-note"></p></details>
      </div></details>
      <section class="im-panel im-review" aria-labelledby="image-manager-review-title"><div class="im-review-title"><h3 id="image-manager-review-title">Quarterly check-in</h3><span class="im-tag" id="image-manager-review-badge">Checking…</span></div><p class="im-muted" id="image-manager-review"></p><p class="im-muted">After checking the galleries you worked on, mark your review complete. This resets the reminder; it does not scan all galleries.</p><button class="im-secondary" id="image-manager-completed" type="button">Mark my review complete</button></section>
      <details class="im-details" id="image-manager-history"><summary>Recent activity<span class="im-summary-note">Previous scans and preparation</span></summary><div class="im-detail-body"><p class="im-muted">Past results are history. Current image holds are listed in the red box above.</p><ul class="im-jobs" id="image-manager-jobs" aria-label="Recent image jobs"></ul></div></details>
    </div>
  </dialog><script data-k4-image-manager>(()=>{
    const byId=id=>document.getElementById('image-manager-'+id),open=byId('open'),dialog=byId('dialog'),select=byId('gallery'),message=byId('message');
    let data=null,loading=false,busy=false;
    const number=value=>Number(value||0).toLocaleString();
    const date=value=>value?new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Not yet recorded';
    const galleryName=value=>String(value||'').replace(/^Galleries\//,'').replace(/^Painterly-Fine-Art-Photography\s*\/\s*/,'Painterly · ').replace(/^Fine-Art-Photography\s*\/\s*/,'Traditional · ').replace(/Facing-History\s*\/\s*/,'').replace(/\s*\/\s*/g,' / ').replace(/-/g,' ');
    function notify(text,error=false){message.hidden=false;message.dataset.error=String(error);message.textContent=text;}
    async function request(path,body){const response=await fetch('/__k4stats/images/'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Request failed.');return result;}
    function selected(){return data?.galleries?.find(g=>g.id===select.value);}
    function runnerStatus(){const online=data?.runnerLastSeenAt&&Date.now()-Date.parse(data.runnerLastSeenAt)<120000,node=byId('runner');node.dataset.offline=String(!online);node.textContent=data?.runnerMode==='cloud'?(online?'● Automatic converter connected':'● Converter checking in; requests stay queued'):(online?'● Local converter connected':'● Local converter offline; requests stay queued');}
    function estimate(){
      const gallery=selected(),count=gallery?.requiredConversions,cloud=data?.runnerMode==='cloud',verified=data?.budget?.cloudflareVerified,remaining=data?.budget?.cloudflareRemaining;
      byId('remaining-label').textContent=cloud?'Free conversions left':'Local conversion cost';
      byId('remaining').textContent=cloud?(verified?number(remaining):'Unavailable'):'Free';
      byId('estimate').textContent=gallery?(Number.isInteger(count)?number(count):'After scan'):'—';
      byId('projected').textContent=gallery&&cloud&&verified&&Number.isInteger(count)?number(Math.max(0,remaining-count)):cloud?'—':'Free';
      byId('scan').disabled=busy||!gallery;byId('batch').disabled=busy||!gallery||count===0;
      for(const button of dialog.querySelectorAll('[data-retry-image]')){const pending=(data?.jobs||[]).some(job=>job.imageId===button.dataset.retryImage&&['queued','running'].includes(job.state));button.disabled=busy||pending;button.textContent=pending?'Recheck queued':'Recheck this image';}
      byId('batch').textContent=cloud?'Prepare selected gallery':'Prepare locally — free';
      byId('batch-help').textContent=!gallery?'Choose a gallery above first.':count===0?'All images in this gallery are prepared. If you edited photos, use Scan above.':cloud?'Prepares missing copies using the allowance shown. Work beyond the allowance waits for the next reset.':'Runs on this computer with the free local encoder.';
      byId('scan-date').textContent=gallery?'Last successful scan: '+date(gallery.lastScanAt):'Choose a gallery to enable scanning.';
      byId('budget-brief').textContent=cloud?(verified?number(remaining)+' free conversions left · resets '+date(data.budget.resetsAt):'Cloud allowance unavailable'):'Local preparation uses no cloud conversions';
    }
    function attention(){
      const count=data?.progress?.failed||0,node=byId('hold');node.dataset.attention=String(count>0);node.disabled=!count;node.setAttribute('aria-label',count+' image'+(count===1?'':'s')+' need'+(count===1?'s':'')+' attention — show details');
      byId('attention').hidden=!count;byId('attention-title').textContent=count+' image'+(count===1?' needs':'s need')+' attention';
      const holds=byId('holds');holds.replaceChildren();
      for(const item of data?.attention||[]){
        const article=document.createElement('article');article.className='im-hold-item';
        const thumbnail=document.createElement('img');thumbnail.src='https://www.k4studios.com/img/'+encodeURIComponent(item.imageId)+'/s.jpg';thumbnail.alt='Image '+item.imageId;thumbnail.loading='lazy';article.append(thumbnail);
        const content=document.createElement('div'),name=document.createElement('strong');name.textContent='Image '+item.imageId;content.append(name);
        if(item.galleryLabel){const path=document.createElement('p');path.className='im-path';path.textContent=galleryName(item.galleryLabel);content.append(path);}
        const reason=document.createElement('p'),watermark=/watermark/i.test(item.reason);reason.textContent=item.deliveryIncident?'Missing delivery size'+(item.slots.length===1?'':'s')+': '+item.slots.map(s=>s.toUpperCase()).join(', ')+'. Recheck this image to repair the verified copies.':watermark?'SmugMug still reports a watermark. If you’ve cleared it, recheck this image.':'The WebP copy could not be prepared. Review the image, then recheck it.';content.append(reason);
        const links=document.createElement('div');links.className='im-links';
        if(item.gallery){const button=document.createElement('button');button.type='button';button.className='im-secondary';button.dataset.retryImage=item.imageId;button.textContent='Recheck this image';button.addEventListener('click',()=>action('retry',{imageId:item.imageId}));links.append(button);}
        if(item.imageUrl){const link=document.createElement('a');link.className='im-link';link.href=item.imageUrl;link.target='_blank';link.rel='noopener';link.textContent='View image ↗';links.append(link);}
        content.append(links);const details=document.createElement('details'),summary=document.createElement('summary'),text=document.createElement('p');summary.textContent='Exact reason';text.textContent=item.reason;details.append(summary,text);content.append(details);article.append(content);holds.append(article);
      }
      if(count&&!holds.childElementCount){const p=document.createElement('p');p.textContent='Image details are unavailable. Refresh status to try again.';const button=document.createElement('button');button.type='button';button.className='im-secondary';button.textContent='Refresh status';button.addEventListener('click',refresh);holds.append(p,button);}
    }
    function history(){const jobs=byId('jobs');jobs.replaceChildren();for(const job of data.jobs||[]){const li=document.createElement('li'),heading=document.createElement('div'),name=document.createElement('strong'),state=document.createElement('span'),result=document.createElement('p');heading.className='im-job-heading';name.textContent=(job.kind==='scan'?'Scan · ':job.kind==='batch'?'Preparation · ':'Image · ')+galleryName(job.label||job.imageId||'');state.className='im-job-state';state.dataset.state=job.state;state.textContent=job.state==='completed'?'Complete':job.state==='failed'?'Past failure':job.state==='running'?'Running':'Queued';heading.append(name,state);result.textContent=[job.result,job.error].filter(Boolean).join(' · ');li.append(heading,result);jobs.append(li);}}
    async function refresh(){
      if(loading)return;loading=true;
      try{
        data=await request('summary');const value=select.value;select.replaceChildren(new Option('Choose a gallery…',''));for(const g of data.galleries)select.add(new Option(galleryName(g.label),g.id));select.value=value;
        const p=data.progress;byId('ready').textContent=p?number(p.ready):'—';byId('waiting').textContent=p?number((p.queued||0)+(p.running||0)):'—';byId('held').textContent=p?number(p.failed):'—';
        open.dataset.due=String(data.review.due);open.dataset.attention=String((p?.failed||0)>0);byId('badge').textContent=p?.failed?number(p.failed)+' image'+(p.failed===1?' needs':'s need')+' attention':data.review.due?'Review due':'';
        byId('review-badge').textContent=data.review.due?'Review due':'Up to date';byId('review').textContent='Last review: '+date(data.review.completedAt)+(data.review.nextDue?' · Next reminder: '+date(data.review.nextDue):'');
        byId('budget-note').textContent=data.runnerMode==='cloud'?'S quality 60 · M quality 50 · L quality 75; XL/X2 remain JPEG. Three conversions are reserved per image. Our monthly cap is '+data.budget.limit+'; resets '+new Date(data.budget.resetsAt).toLocaleString()+'. Excess work stays queued.'+(data.budget.accountUsageKnown?'':' This counter tracks our application cap; Cloudflare’s account allowance may be reached earlier.'):'Local S/M/L encoding is free. XL/X2 remain JPEG. These manual batches use no cloud image transformations.';
        attention();history();estimate();runnerStatus();
      }catch(error){notify(error.message,true);}finally{loading=false;}
    }
    async function action(kind,body){
      if(busy)return;busy=true;estimate();byId('completed').disabled=true;notify('Sending request…');
      try{const result=await request(kind,body);notify(kind==='review'?'Review complete. Your next reminder is in three months. No galleries were scanned.':kind==='retry'?result.alreadyReady?'This image is already prepared. Status has been refreshed.':'Recheck queued for image '+body.imageId+'. Only this image will be checked.':kind==='scan'?'Scan queued for '+galleryName(selected()?.label)+'. Changed images will rebuild automatically.':'Preparation queued for '+galleryName(selected()?.label)+'. Work stays within the free allowance.');await refresh();}
      catch(error){notify(error.message,true);}finally{busy=false;byId('completed').disabled=false;estimate();}
    }
    open.addEventListener('click',async()=>{dialog.showModal();try{await request('delivery');}catch(error){notify('Delivery check failed: '+error.message,true);}await refresh();dialog.scrollTop=0;});byId('close').addEventListener('click',()=>dialog.close());byId('hold').addEventListener('click',()=>{byId('attention').scrollIntoView({block:'nearest',behavior:'smooth'});byId('attention').focus({preventScroll:true});});
    select.addEventListener('change',()=>{message.hidden=true;estimate();});byId('completed').addEventListener('click',()=>action('review',{completed:true}));byId('scan').addEventListener('click',()=>action('scan',{gallery:select.value}));byId('batch').addEventListener('click',()=>action('batch',{gallery:select.value,approved:true}));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});window.addEventListener('focus',refresh);setInterval(()=>{runnerStatus();if(dialog.open&&!document.hidden)refresh();},5000);refresh();
  })();</script>`;
}
