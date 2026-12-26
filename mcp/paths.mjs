import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {videoType} from '../api/ops/schema.js';

export class PolicyError extends Error { constructor(code, message) { super(message); this.name='PolicyError'; this.code=code; } }
export const limits=Object.freeze({file:100*1024*1024,glmPack:1024*1024*1024,video:4096*1024*1024,total:200*1024*1024,outputs:1200,outputBytes:256*1024*1024});
export function inside(root, target) { const rel=path.relative(root,target); return rel==='' || (!rel.startsWith(`..${path.sep}`)&&rel!=='..'&&!path.isAbsolute(rel)); }
const noFollow=constants.O_NOFOLLOW||0;
export class Workspace {
  constructor(root){ this.root=path.resolve(root); }
  async init(){
    // Never silently create or select a broad directory on the user's behalf.
    const s=await fs.lstat(this.root);
    if(!s.isDirectory()||s.isSymbolicLink()) throw new PolicyError('WORKSPACE','Workspace must be an existing real directory, not a link.');
    this.root=await fs.realpath(this.root); return this;
  }
  async resolve(relative){
    if(typeof relative!=='string'||!relative||relative.length>2048||/[\x00-\x1f]/.test(relative)||path.isAbsolute(relative)||/^[a-z]:|^[\\/]|:/.test(relative)) throw new PolicyError('PATH','Use a relative path inside the configured workspace.');
    const parts=relative.split(/[\\/]/);
    if(parts.some(p=>p==='..'||p===''||p==='.'||/[. ]$/.test(p))) throw new PolicyError('PATH','Empty, dot, parent, and ambiguous path segments are not allowed.');
    let current=this.root;
    for(const part of parts){
      current=path.join(current,part);
      const stat=await fs.lstat(current);
      if(stat.isSymbolicLink()) throw new PolicyError('LINK','Symbolic links and directory junctions are not accepted.');
      const real=await fs.realpath(current);
      if(!inside(this.root,real)) throw new PolicyError('PATH','Path escapes the workspace.');
    }
    return current;
  }
  async openInput(relative,maximum,limitMessage){
    const filename=await this.resolve(relative);
    const fd=await fs.open(filename,constants.O_RDONLY|noFollow);
    try {
      const stat=await fd.stat();
      if(!stat.isFile()||stat.nlink>1) throw new PolicyError('LINK','Only regular files with a single filesystem link are accepted.');
      if(stat.size>maximum) throw new PolicyError('LIMIT',limitMessage);
      await this.resolve(relative);
      return {name:path.basename(filename),fd,size:stat.size};
    } catch(error){await fd.close();throw error;}
  }
  async read(relative,maximum=limits.file){
    const message=`An input file exceeds ${maximum/1048576} MiB.`,{name,fd}=await this.openInput(relative,maximum,message);
    try {
      const bytes=await fd.readFile();
      if(bytes.length>maximum) throw new PolicyError('LIMIT',message);
      // Recheck immediately after opening; the private workspace is not an OS sandbox.
      await this.resolve(relative);
      return {name,bytes};
    } finally {await fd.close();}
  }
  /** A video stays open for the browser to stream. Anything else is read as usual. */
  async readMedia(relative){
    const media=await this.openInput(relative,limits.video,'The video exceeds 4 GiB.');
    let keep=false;
    try {
      const head=Buffer.alloc(16),{bytesRead}=await media.fd.read(head,0,16,0);
      const mime=videoType(media.name,head.subarray(0,bytesRead));
      if(mime){keep=true;return {...media,mime};}
    } finally {if(!keep)await media.fd.close();}
    return this.read(relative);
  }
  async createOutput(){
    const directory=path.join(this.root,`pdf4agent-output-${randomUUID()}`);
    await fs.mkdir(directory,{recursive:false});
    if(!inside(this.root,await fs.realpath(directory))) throw new PolicyError('PATH','Output directory escapes the workspace.');
    return directory;
  }
  async write(directory,name,bytes,index){
    if(!inside(this.root,directory)||path.dirname(directory)!==this.root) throw new PolicyError('PATH','Invalid output directory.');
    const stat=await fs.lstat(directory);
    if(!stat.isDirectory()||stat.isSymbolicLink()||!inside(this.root,await fs.realpath(directory))) throw new PolicyError('LINK','Output directory was replaced.');
    let safe=String(name||`result-${index+1}`).normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').slice(0,160);
    if(!safe||safe==='.'||safe==='..'||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe)) safe=`result-${index+1}.bin`;
    // Prefix also makes duplicate names in a multi-output response collision-free.
    const filename=path.join(directory,`${String(index+1).padStart(3,'0')}-${safe}`);
    const fd=await fs.open(filename,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|noFollow,0o600);
    try {await fd.writeFile(bytes);} finally {await fd.close();}
    return {path:path.relative(this.root,filename).split(path.sep).join('/'),name:safe,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
  }
  async removeOutput(directory){
    if(!directory||path.dirname(directory)!==this.root||!path.basename(directory).startsWith('pdf4agent-output-')) return;
    const s=await fs.lstat(directory).catch(()=>null);
    if(s?.isDirectory()&&!s.isSymbolicLink()&&inside(this.root,await fs.realpath(directory))) await fs.rm(directory,{recursive:true,force:true});
  }
}
