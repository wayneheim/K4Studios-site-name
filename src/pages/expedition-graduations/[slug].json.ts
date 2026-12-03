import type { APIRoute } from 'astro';
import { expeditionGraduations } from '../../lib/expeditionGraduationData.js';

// These become physical JSON files at build time. No request-time function.
export const prerender = true;
export function getStaticPaths() {
  return Object.entries(expeditionGraduations).map(([slug,list])=>({params:{slug},props:{list}}));
}
export const GET: APIRoute = ({props})=>new Response(JSON.stringify(props.list),{
  headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=86400'},
});
