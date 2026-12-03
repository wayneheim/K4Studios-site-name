const { createPhotoShootImporter, ImportError } = require('./photo-shoot-26-api.cjs');
const { createLocalOwnerApi } = require('./smugmug-image-urls.cjs');

function createHandler({root = process.cwd(), getApi = createLocalOwnerApi, isLocal = () => process.env.NETLIFY_DEV === 'true'} = {}) {
  let ownerPromise,verifiedAt=0;
  const verifiedApi=()=>{
    if(!ownerPromise || Date.now()-verifiedAt>5*60*1000) {
      verifiedAt=Date.now();
      ownerPromise=Promise.resolve().then(getApi).catch(error=>{ownerPromise=null;throw error;});
    }
    return ownerPromise;
  };
  const importer = createPhotoShootImporter({root,getApi:verifiedApi});
  return async event => {
    const headers = {'Content-Type':'application/json','Cache-Control':'no-store'};
    const reply = (statusCode, body) => ({statusCode,headers,body:JSON.stringify(body)});
    if (!isLocal()) return reply(403,{error:'Photo Shoot Scraper 26-api is a local admin tool.'});
    if (event.httpMethod === 'OPTIONS') return {statusCode:204,headers,body:''};
    try {
      const action = event.queryStringParameters?.action;
      if (event.httpMethod === 'GET') {
        if (action === 'list') return reply(200,importer.list());
        if (action === 'read') return reply(200,importer.read(event.queryStringParameters?.path));
      }
      if (event.httpMethod === 'POST') {
        let body;
        try { body = JSON.parse(event.body || '{}'); }
        catch { return reply(400,{error:'Invalid JSON request.'}); }
        if (action === 'createFolder') return reply(200,importer.createFolder(body.folderPath));
        if (action === 'start') return reply(200,await importer.start(body));
        if (action === 'next') return reply(200,await importer.next(body.sessionId));
        if (action === 'commit') return reply(200,await importer.commit(body.sessionId));
      }
      return reply(400,{error:'Unknown Photo Shoot Scraper action.'});
    } catch (error) {
      if (error instanceof ImportError) return reply(error.status,{error:error.message,retryable:/already processing/.test(error.message)});
      const ownerError = /^The saved SmugMug owner (?:connection (?:was not found|is incomplete)|identity could not be verified)\.$/.test(error.message);
      const message = ownerError ? error.message
        : /^SmugMug HTTP (?:401|403)$/.test(error.message) ? 'SmugMug rejected the saved owner authorization.'
        : /^SmugMug HTTP 404$/.test(error.message) ? 'SmugMug could not find this gallery or image. Check the gallery URL.'
        : /^SmugMug HTTP 429$/.test(error.message) ? 'SmugMug is limiting API requests. Wait before trying again; the destination was not changed.'
        : 'The capture could not complete. Check the connection and try again. No incomplete capture was written.';
      // Never print OAuth headers, API bodies, source URLs, or environment values.
      const code=/^[A-Z0-9_]{1,40}$/.test(error.code||'')?error.code:undefined;
      const http=error.message?.match(/^SmugMug HTTP (\d{3})$/)?.[1];
      console.error('[Photo Shoot Scraper 26-api] request failed',JSON.stringify({action:event.queryStringParameters?.action,code,http}));
      if(http==='401'||http==='403')ownerPromise=null;
      return reply(http==='429'?429:502,{error:message,retryable:!ownerError && (!http || Number(http)>=500)});
    }
  };
}

exports.createHandler = createHandler;
exports.handler = require('./function-budget.cjs').withFunctionBudget('photoShootScraperApi',createHandler());
