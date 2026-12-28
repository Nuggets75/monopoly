import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultContent } from '../shared/content.ts';
import { diff, patch, problems, type Patch } from '../shared/setup.ts';
import { BUILTIN, type PieceInfo } from '../shared/pieces.ts';
import type { Content } from '../shared/types.ts';

const read = (f: string) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
function write(f: string, data: unknown) {
  writeFileSync(f + '.tmp', JSON.stringify(data));
  renameSync(f + '.tmp', f);
}

/** the content as the admin left it, with a history of earlier versions, and the saved games */
export class Store {
  content: Content;
  readonly def = defaultContent();
  private rev = 0;
  constructor(private dir: string) {
    for (const d of ['', 'versions', 'games', 'pieces']) mkdirSync(join(dir, d), { recursive: true });
    const saved = read(join(dir, 'content.json')) as { rev: number; patch: Patch } | null;
    this.rev = saved?.rev ?? 0;
    this.content = this.build(saved?.patch ?? null);
  }
  private build(p: Patch | null): Content {
    let c = patch(this.def, p);
    const bad = problems(c);
    if (bad.length) { console.error('The saved content does not fit this version, using the built-in one:', bad.slice(0, 5)); c = patch(this.def, null); }
    c.rev = this.rev;
    return c;
  }
  /** returns problems or null */
  save(c: Content, note: string): string[] | null {
    const bad = problems(c);
    if (bad.length) return bad;
    const p = diff(this.def, c);
    this.rev++;
    write(join(this.dir, 'content.json'), { rev: this.rev, patch: p });
    write(join(this.dir, 'versions', `${String(this.rev).padStart(6, '0')}.json`), { rev: this.rev, at: Date.now(), note: note.slice(0, 200), patch: p });
    for (const f of this.files().slice(0, -60)) unlinkSync(join(this.dir, 'versions', f));
    this.content = this.build(p);
    return null;
  }
  private files() { return readdirSync(join(this.dir, 'versions')).filter((f) => f.endsWith('.json')).sort(); }
  versions() { return this.files().reverse().flatMap((f) => { const v = read(join(this.dir, 'versions', f)); return v ? [{ rev: v.rev, at: v.at, note: v.note }] : []; }); }
  version(rev: number): Content | null {
    const v = read(join(this.dir, 'versions', `${String(rev).padStart(6, '0')}.json`));
    return v ? patch(this.def, v.patch) : null;
  }

  saveGame(code: string, data: unknown) { write(join(this.dir, 'games', `${code}.json`), data); }
  dropGame(code: string) { try { unlinkSync(join(this.dir, 'games', `${code}.json`)); } catch { /* was never saved */ } }
  games(): any[] { return readdirSync(join(this.dir, 'games')).filter((f) => /^[A-Z0-9]+\.json$/.test(f)).flatMap((f) => read(join(this.dir, 'games', f)) ?? []); }

  // ------------------------------------------------------------ pieces of your own: a model file each and a list
  private own(): PieceInfo[] { return read(join(this.dir, 'pieces', 'list.json')) ?? []; }
  private hidden(): string[] { return read(join(this.dir, 'pieces', 'hidden.json')) ?? []; }
  /** everything players can choose */
  pieces(all = false): PieceInfo[] { const off = new Set(this.hidden()); return [...this.own(), ...BUILTIN].filter((p) => all || !off.has(p.id)); }
  hiddenPieces() { return this.hidden(); }
  pieceFile(id: string): Buffer | null { try { return readFileSync(join(this.dir, 'pieces', `${id}.bin`)); } catch { return null; } }
  savePiece(id: string, name: string, data: Buffer | null): string | null {
    if (!/^own-[a-z0-9]{4,16}$/.test(id)) return 'Bad id';
    const l = this.own(), old = l.find((p) => p.id === id);
    if (data) {
      if (data.length < 24 || data.length > 6e6 || data.readUInt32LE(0) !== 0x314b4f54) return 'This is not a piece';
      writeFileSync(join(this.dir, 'pieces', `${id}.bin`), data);
    } else if (!old) return 'No such piece';
    const p: PieceInfo = { id, name: name.slice(0, 40) || 'Piece', kind: 'Your own', v: data ? Date.now().toString(36) : old!.v };
    write(join(this.dir, 'pieces', 'list.json'), old ? l.map((x) => (x.id === id ? p : x)) : [...l, p]);
    return null;
  }
  dropPiece(id: string) { write(join(this.dir, 'pieces', 'list.json'), this.own().filter((p) => p.id !== id)); try { unlinkSync(join(this.dir, 'pieces', `${id}.bin`)); } catch { /* gone already */ } }
  hidePieces(ids: string[]) { write(join(this.dir, 'pieces', 'hidden.json'), ids.filter((i) => BUILTIN.some((p) => p.id === i))); }
}
