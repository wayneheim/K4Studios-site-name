const {createConverter,ConversionError}=require('./expedition-converter.cjs');
function createHandler({root=process.cwd(),isLocal=()=>process.env.NETLIFY_DEV==='true',now}={}){
  const converter=createConverter({root,now});
  return async event=>{
    const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
    const reply=(status,body)=>({statusCode:status,headers,body:JSON.stringify(body)});
    if(!isLocal())return reply(403,{error:'Create Expedition is a local admin tool.'});
    const action=event.queryStringParameters?.action;
    try{
      if(event.httpMethod==='GET'&&action==='options')return reply(200,converter.options());
      if(event.httpMethod==='GET'&&action==='source')return reply(200,converter.source(event.queryStringParameters?.path));
      if(event.httpMethod==='POST'){
        let body;try{body=JSON.parse(event.body||'{}');}catch{return reply(400,{error:'Invalid JSON request.'});}
        if(action==='preview')return reply(200,await converter.preview(body));
        if(action==='create')return reply(200,await converter.create(body));
      }
      return reply(400,{error:'Unknown Expedition conversion action.'});
    }catch(error){
      const known=error instanceof ConversionError||error.status;
      return reply(known?error.status:500,{error:known?error.message:'The conversion could not finish. No partial listing was retained. Check the source files and try again.',
        ...(error.code==='MISSING_IMAGE_URLS'?{code:error.code,missingCount:error.missingCount}:{})});
    }
  };
}
exports.createHandler=createHandler;
exports.handler=require('./function-budget.cjs').withFunctionBudget('createExpedition',createHandler());
