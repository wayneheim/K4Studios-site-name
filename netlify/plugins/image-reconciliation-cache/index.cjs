// Private build metadata only. No function, timer, visitor fetch or public file.
const registry='.netlify/image-reconciliation/registry';
module.exports={
 async onPreBuild({utils}){await utils.cache.restore(registry);},
 async onPostBuild({utils}){await utils.cache.save(registry);},
 async onError({utils}){await utils.cache.save(registry);}
};
