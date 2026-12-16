// P4A-ENC v1: magic (7 bytes), version (1), salt (16), IV (12),
// encrypted .p4a ZIP, GCM tag (16). The entire header is authenticated.
// Algorithm parameters are fixed by version, never supplied by the archive.
const magic=new TextEncoder().encode('P4A-ENC');
const version=1,saltStart=magic.length+1,ivStart=saltStart+16,headerSize=ivStart+12,tagSize=16;
const maxArchive=96*1024*1024+4096; // Same payload limit as translation-project.js.
const keys=new WeakMap();

function remember(key,salt){
  // Cloning or serializing the handle cannot persist a usable key.
  const protection=Object.freeze({});
  keys.set(protection,{key,salt});
  return protection;
}

async function derive(password,salt){
  if(!globalThis.crypto?.subtle)throw Error('crypto');
  if(typeof password!=='string'||!password.length||password.length>4096||/[\0\ud800-\udfff]/u.test(password))
    throw Error('password');
  const raw=new TextEncoder().encode(password);
  let base;
  try{
    base=await crypto.subtle.importKey('raw',raw,'PBKDF2',false,['deriveKey']);
  }finally{raw.fill(0);}
  return crypto.subtle.deriveKey(
    {name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']
  );
}

async function read(file,prefix=false){
  const bytes=file.bytes instanceof Uint8Array?file.bytes:null;
  const size=bytes?bytes.byteLength:file.size;
  if(!Number.isSafeInteger(size)||size<0||size>maxArchive+headerSize+tagSize)throw Error('limit');
  const end=prefix?Math.min(size,magic.length):size;
  if(bytes)return bytes.subarray(0,end);
  const data=new Uint8Array(await file.slice(0,end).arrayBuffer());
  if(data.length!==end)throw Error('project');
  return data;
}

const matches=bytes=>magic.every((value,i)=>bytes[i]===value);
const parameters=header=>({
  name:'AES-GCM',iv:header.subarray(ivStart),additionalData:header,tagLength:tagSize*8
});

export async function isEncryptedProject(file){
  return matches(await read(file,true));
}

export async function createProtection(password){
  const salt=crypto.getRandomValues(new Uint8Array(16));
  return remember(await derive(password,salt),salt);
}

export async function encryptProject(bytes,protection){
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>maxArchive)throw Error('limit');
  if(!keys.has(protection))throw Error('password');
  const {key,salt}=keys.get(protection);
  const header=new Uint8Array(headerSize);
  header.set(magic);
  header[magic.length]=version;
  header.set(salt,saltStart);
  // A session may save many times with one derived key. Never reuse its IV.
  crypto.getRandomValues(header.subarray(ivStart));
  const ciphertext=await crypto.subtle.encrypt(parameters(header),key,bytes);
  const result=new Uint8Array(headerSize+ciphertext.byteLength);
  result.set(header);
  result.set(new Uint8Array(ciphertext),headerSize);
  return result;
}

export async function decryptProject(file,password){
  const data=await read(file);
  if(data.length<=headerSize+tagSize||!matches(data)||data[magic.length]!==version)throw Error('project');
  const header=new Uint8Array(data.subarray(0,headerSize));
  const salt=header.slice(saltStart,ivStart);
  const key=await derive(password,salt);
  const plain=await crypto.subtle.decrypt(parameters(header),key,data.subarray(headerSize));
  return {bytes:new Uint8Array(plain),protection:remember(key,salt)};
}
