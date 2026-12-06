/** Output adapters, by id. The machine profile lists which ones apply (`outputs`). */
import type { Build, ExportContext, OutputAdapter } from '../../core/model/types';
import type { Build3mfRequest } from './threemf';
import { safeFileName } from './names';
import { jobSummary } from './job-summary';

export { safeFileName };

/** The 3MF package as compressed chunks (a Blob takes them without joining). */
type ThreeMfWriter = (req: Build3mfRequest) => Promise<Uint8Array[]>;
let writer: ThreeMfWriter = async (req) => {
  const { geometryWorker, ensureInWorker } = await import('../../geometry/client');
  await ensureInWorker(new Set(req.parts.map((p) => p.meshId)));
  return geometryWorker().export3mf(req);
};
/** Tests: write without a worker. */
export const setThreeMfWriter = (w: ThreeMfWriter) => { writer = w; };


export function threeMfRequest(build: Readonly<Build>, ctx: Pick<ExportContext, 'machine'>, title: string): Build3mfRequest {
  const used = Object.values(build.parts).filter((p) => Object.values(build.instances).some((i) => i.partId === p.id));
  const index = new Map(used.map((p, k) => [p.id, k]));
  return {
    parts: used.map((p) => ({ name: p.name, meshId: p.meshId })),
    items: Object.values(build.instances).flatMap((i) => index.has(i.partId) ? [{ part: index.get(i.partId)!, transform: Array.from(i.transform), ...(i.labels?.length ? { labels: i.labels.map((l) => ({ text: l.text, ...l.placement })) } : {}) }] : []),
    metadata: { Title: title, Application: 'Buildroom', CreationDate: new Date().toISOString().slice(0, 10), Description: `${ctx.machine.vendor} ${ctx.machine.model}` },
  };
}

export const threeMfBuild: OutputAdapter = {
  id: '3mf-build',
  label: '3MF build',
  description: 'Every part once, with each placed copy as a build item: opens in most build preparation and slicing software.',
  technologies: ['polymer-pbf', 'metal-pbf', 'vpp', 'mex'],
  async export(build, ctx) {
    ctx.progress(0.1, 'Writing 3MF…');
    const chunks = await writer(threeMfRequest(build, ctx, build.name));
    ctx.progress(1);
    return [{ fileName: `${safeFileName(build.name)}.3mf`, blob: new Blob(chunks as BlobPart[], { type: 'model/3mf' }) }];
  },
};

const ADAPTERS: OutputAdapter[] = [threeMfBuild, jobSummary];
export const registerAdapter = (a: OutputAdapter) => { if (!ADAPTERS.some((x) => x.id === a.id)) ADAPTERS.push(a); };
export const getAdapter = (id: string) => ADAPTERS.find((a) => a.id === id);
/** Adapters the machine offers for this build's technology, in the profile's order. */
export const adaptersFor = (build: Readonly<Build>, outputs: string[]) =>
  outputs.map(getAdapter).filter((a): a is OutputAdapter => !!a && a.technologies.includes(build.technology));
