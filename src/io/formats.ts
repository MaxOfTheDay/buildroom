/**
 * The file types Buildroom can add, in one list. Main-thread safe (no parsers here): the file dialog's
 * accept list, drag-and-drop hints, the palette and the "unsupported file" message all read from it.
 * The readers themselves live in `importers/` and run in the geometry worker (`import.ts`).
 */
import type { SourceFormat } from '../core/model/types';

export interface FormatInfo {
  id: SourceFormat;
  label: string;
  extensions: string[];            // lower case, without the dot
  kind: 'mesh' | 'cad';            // cad = tessellated from exact geometry (loads the CAD reader on first use)
}

export const FORMATS: FormatInfo[] = [
  { id: 'stl', label: 'STL', extensions: ['stl'], kind: 'mesh' },
  { id: '3mf', label: '3MF', extensions: ['3mf'], kind: 'mesh' },
  { id: 'obj', label: 'OBJ', extensions: ['obj'], kind: 'mesh' },
  { id: 'ply', label: 'PLY', extensions: ['ply'], kind: 'mesh' },
  { id: 'off', label: 'OFF', extensions: ['off'], kind: 'mesh' },
  { id: 'amf', label: 'AMF', extensions: ['amf'], kind: 'mesh' },
  { id: 'gltf', label: 'glTF', extensions: ['glb', 'gltf'], kind: 'mesh' },
  { id: 'dae', label: 'Collada', extensions: ['dae'], kind: 'mesh' },
  { id: 'x3d', label: 'X3D', extensions: ['x3d'], kind: 'mesh' },
  { id: 'wrl', label: 'VRML', extensions: ['wrl', 'vrml'], kind: 'mesh' },
  { id: '3ds', label: '3DS', extensions: ['3ds'], kind: 'mesh' },
  { id: 'step', label: 'STEP', extensions: ['step', 'stp'], kind: 'cad' },
  { id: 'iges', label: 'IGES', extensions: ['iges', 'igs'], kind: 'cad' },
  { id: 'brep', label: 'BREP', extensions: ['brep', 'brp'], kind: 'cad' },
];

/** Containers that hold any of the above. */
export const ARCHIVES = ['zip', 'gz'];

/** For `<input accept>`. */
export const ACCEPT = [...FORMATS.flatMap((f) => f.extensions), ...ARCHIVES].map((e) => `.${e}`).join(',');

/** "STL, 3MF, OBJ, … or a zip of them" for messages and hints. */
export const FORMAT_LIST = `${FORMATS.map((f) => f.label).join(', ')}, or a zip of them`;

/** "STL, 3MF, STEP and 11 more": the named formats first, then a count of the rest, so new readers show up by themselves. */
export function formatSummary(named: SourceFormat[] = ['stl', '3mf', 'step']): string {
  const labels = named.map((id) => FORMATS.find((f) => f.id === id)?.label).filter(Boolean);
  const rest = FORMATS.length - labels.length;
  return rest > 0 ? `${labels.join(', ')} and ${rest} more` : labels.join(', ');
}

const BY_EXT = new Map(FORMATS.flatMap((f) => f.extensions.map((e) => [e, f.id] as const)));
export const extensionOf = (fileName: string) => { const m = /\.([^./\\]+)$/.exec(fileName); return m ? m[1].toLowerCase() : ''; };
export const formatFromExtension = (fileName: string): SourceFormat | undefined => BY_EXT.get(extensionOf(fileName));
export const formatInfo = (id: SourceFormat) => FORMATS.find((f) => f.id === id)!;
export const isSupportedName = (fileName: string) => BY_EXT.has(extensionOf(fileName)) || ARCHIVES.includes(extensionOf(fileName));

/**
 * The MIME type each extension is registered under when the installed app opens files from the system
 * (Chrome/Edge `file_handlers`). Only the keys matter to the browser; where IANA has a type it is used.
 */
export const EXTENSION_MIME: Record<string, string> = {
  stl: 'model/stl', '3mf': 'model/3mf', obj: 'model/obj', ply: 'model/x-ply', off: 'model/x-off', amf: 'application/x-amf',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', dae: 'model/vnd.collada+xml', x3d: 'model/x3d+xml',
  wrl: 'model/vrml', vrml: 'model/vrml', '3ds': 'application/x-3ds',
  step: 'model/step', stp: 'model/step', iges: 'model/iges', igs: 'model/iges', brep: 'model/x-brep', brp: 'model/x-brep',
};

export interface FileHandler { action: string; name: string; accept: Record<string, string[]> }

/**
 * The installed app's `file_handlers` (public/manifest.webmanifest, kept equal by test/manifest.test.ts):
 * one entry for meshes and one for CAD, so the system names them apart. Archives are left out: a zip is
 * rarely only 3D files, and Buildroom should not become the system's zip opener.
 */
export function fileHandlers(): FileHandler[] {
  const entry = (name: string, kind: FormatInfo['kind']): FileHandler => {
    const accept: Record<string, string[]> = {};
    for (const f of FORMATS.filter((f) => f.kind === kind)) {
      for (const e of f.extensions) (accept[EXTENSION_MIME[e]] ??= []).push(`.${e}`);
    }
    return { action: './', name, accept };
  };
  return [entry('3D model', 'mesh'), entry('CAD model', 'cad')];
}

/** CAD tessellation quality (STEP, IGES, BREP). */
export type CadQuality = 'coarse' | 'normal' | 'fine';
export interface ImportOptions { cadQuality: CadQuality }
export const DEFAULT_IMPORT_OPTIONS: ImportOptions = { cadQuality: 'normal' };
