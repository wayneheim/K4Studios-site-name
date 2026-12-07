require('./controlled-preload.cjs');
const replay=globalThis.fetch;
globalThis.fetch=async(...args)=>{await new Promise(resolve=>setTimeout(resolve,150));return replay(...args);};
