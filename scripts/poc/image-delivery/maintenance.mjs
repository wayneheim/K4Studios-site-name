// Isolated management contracts. Not wired to production routes or storage.
const publicSlot = value => ['s','m','l'].includes(value);
export function deliveryIncident(observation, aliases) {
  const url = new URL(observation.url);
  if (!['www.k4studios.com','k4studios.com','native-pilot.k4studios.com','native-origin-pilot.k4studios.com'].includes(url.hostname)) throw Error('Unapproved delivery host');
  const alias = aliases.find(item => item.path === url.pathname);
  if (!alias || !publicSlot(alias.slot) || !['jpg','webp'].includes(alias.format)) throw Error('Unknown public derivative');
  if (![404,410].includes(observation.status) && !(observation.status >= 500 && observation.status <= 599)) throw Error('Not a missing/delivery-failure observation');
  return { type:'DELIVERY_MISSING_DERIVATIVE', incidentKey:[alias.imageKey,alias.slot,alias.format,alias.generation].join(':'),
    imageKey:alias.imageKey,slot:alias.slot,format:alias.format,generation:alias.generation,path:url.pathname,
    observedAt:observation.observedAt,status:observation.status,state:'unverified' };
}
export async function planAuthenticatedRepair(incident, { administrator, inspect }) {
  // administrator comes only from the existing server auth gate, never POST JSON.
  if (administrator !== true) throw Error('Authentication required');
  const actual = await inspect(incident);
  if (actual.generation !== incident.generation) return { action:'recheck-current-generation', automaticConversion:false };
  if (!actual.routingHealthy) return { action:'repair-delivery-configuration', imageKey:incident.imageKey,slot:incident.slot,format:incident.format,automaticConversion:false };
  if (actual.aliasMatches) return { action:'resolve-incident', alreadyPresent:true,automaticConversion:false };
  // A catalog ready flag does not prove physical object presence.
  return { action:actual.sourceMatches?'restore-verified-alias':'prepare-affected-derivative',
    imageKey:incident.imageKey,slot:incident.slot,format:incident.format,generation:incident.generation,
    automaticConversion:false };
}
export function assertGraduationReady(required, verified) {
  if (!required.length) throw Error('Publication manifest is empty');
  for (const alias of required) {
    const result = verified.find(item => item.path === alias.path);
    if (!publicSlot(alias.slot) || !['webp','jpg'].includes(alias.format) || !result || result.generation !== alias.generation || result.sha256 !== alias.sha256 ||
        !/^[a-f0-9]{64}$/.test(alias.sha256) || result.bytes <= 0 || result.width <= 0 || result.height <= 0 ||
        result.bytes !== alias.bytes || result.width !== alias.width || result.height !== alias.height ||
        result.mime !== (alias.format === 'webp'?'image/webp':'image/jpeg') || result.policyVerified !== true || result.sourceWatermarkVerified !== true)
      throw Error('Permanent publication blocked: '+alias.path);
  }
  return true;
}
export function stageReplacement(state, candidate) {
  return {...structuredClone(state),pending:structuredClone(candidate)};
}
export function commitReplacement(state, expectedRevision, required, verified) {
  if (state.published.revision !== expectedRevision) throw Error('Published revision changed');
  if (!state.pending || required.some(alias => alias.generation !== state.pending.revision)) throw Error('Candidate changed');
  assertGraduationReady(required,verified);
  return {...structuredClone(state),published:state.pending,pending:null};
}
