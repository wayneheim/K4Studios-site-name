// Invocation metadata only: never log request bodies, headers, IDs, or credentials.
function classification(name, method, source = 'unknown') {
  if (['image-like','share-notify','pdf-download'].includes(name)) return {ledger:'transaction',kind:'explicit-visitor-action'};
  if (name==='order-email') return {ledger:'transaction',kind:'order-notification'};
  if (['smart-404','smart-404-lookup'].includes(name)) return {ledger:'browsing',kind:'legacy-lookup'};
  if (['pricingConfig','seriesRegistry','engrainedData','editionState','contentClassificationRegistry'].includes(name) && method==='GET') {
    if(source==='admin')return {ledger:'transaction',kind:'administrative-read'};
    if(source==='public'&&name==='pricingConfig')return {ledger:'browsing',kind:'legacy-public-data-read'};
    return {ledger:'unclassified',kind:'mixed-data-read'};
  }
  return {ledger:'transaction',kind:method==='GET'?'administrative-read':'administrative-action'};
}
function withFunctionBudget(name, handler) {
  return function(event,context) {
    const method=String(event?.httpMethod||event?.requestContext?.http?.method||'UNKNOWN');
    let source='unknown';
    try {
      const url=new URL(event?.headers?.referer||event?.headers?.Referer||'');
      if(['www.k4studios.com','k4studios.com','editorpro-dev.k4studios.com','localhost','127.0.0.1'].includes(url.hostname))source=/^\/admin(?:\/|$)/i.test(url.pathname)?'admin':'public';
    }catch{}
    // Referrer is only an accounting hint, never authentication, and is not logged.
    console.log(JSON.stringify({event:'k4_function_budget',function:name,method,...classification(name,method,source)}));
    return handler.call(this,event,context);
  };
}
module.exports={withFunctionBudget,classification};
