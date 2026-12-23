/** User-approved handwriting rules. No scan, file name or page text is stored. */
export const dictionaryKind = 'pdf4agent-personal-dictionary';
export const entryLimit = 2000;
export const fileLimit = 1024 * 1024;
const safeWord = /^[\p{L}\p{N}\p{M}·、，。ー－-]+$/u;

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
}
function validText(text, max) {
  return typeof text === 'string' && text.length <= max * 2 && Array.from(text).length <= max &&
    (text === '' || safeWord.test(text));
}
export function isTermCharacter(text) {
  return Boolean(text) && validText(text,1);
}

export function validateTerm(entry) {
  if (!exactKeys(entry,['from','to','left','right','count']) ||
      !entry.from || !validText(entry.from,16) || !validText(entry.to,16) ||
      Array.from(entry.from).length !== Array.from(entry.to).length ||
      !validText(entry.left,1) || !validText(entry.right,1) ||
      !Number.isSafeInteger(entry.count) || entry.count < 1 || entry.count > 999999) {
    throw new TypeError('Invalid handwriting rule');
  }
  const {from,to,left,right,count} = entry;
  return {from,to,left,right,count};
}
function termKey({from,to,left,right}) { return JSON.stringify([from,to,left,right]); }

export function validateDictionary(data) {
  if (!exactKeys(data,['kind','version','entries']) || data.kind !== dictionaryKind || data.version !== 1 ||
      !Array.isArray(data.entries) || data.entries.length > entryLimit) throw new TypeError('Invalid dictionary');
  const entries = data.entries.map(validateTerm);
  if (new Set(entries.map(termKey)).size !== entries.length) throw new TypeError('Duplicate dictionary entry');
  return {kind:dictionaryKind,version:1,entries};
}

const empty = () => ({enabled:false,entries:[]});
let fallback = empty();
let storageFailed = false;
const unavailable = () => new Error('Personal dictionary storage unavailable');
function open() {
  return new Promise((resolve,reject) => {
    let request;
    try { request = indexedDB.open('Pdf4Agent.personal',1); }
    catch { reject(unavailable()); return; }
    request.onupgradeneeded = () => request.result.createObjectStore('profiles');
    request.onerror = request.onblocked = () => reject(unavailable());
    request.onsuccess = () => {
      if (storageFailed) request.result.close();
      resolve(request.result);
    };
  });
}
function profile(value) {
  if (value == null) return empty();
  const {enabled,entries} = value;
  if (typeof enabled !== 'boolean') throw new TypeError('Invalid preferences');
  return {enabled,entries:validateDictionary({kind:dictionaryKind,version:1,entries}).entries};
}

// Use a single transaction so concurrent tabs cannot silently drop a confirmation.
// Scope by installation directory as GitHub Pages hosts multiple apps on one origin.
async function transaction(update) {
  const db = await open();
  try {
    return await new Promise((resolve,reject) => {
      const key = new URL('.',location.href).href;
      const tx = db.transaction('profiles',update ? 'readwrite' : 'readonly');
      const store = tx.objectStore('profiles'), read = store.get(key);
      let next;
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(unavailable());
      read.onsuccess = () => {
        try {
          const previous = profile(read.result);
          next = update ? profile(update(previous)) : previous;
          if (update) {
            if (!next.enabled && !next.entries.length) store.delete(key);
            else store.put(next,key);
          }
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    });
  } finally { db.close(); }
}
let pending = Promise.resolve();
function access(update) {
  const run = async () => {
    // Guard both IndexedDB and the in-memory fallback, including direct callers.
    if (globalThis.Pdf4AgentPrivacy?.sensitive) {
      if (update) throw unavailable();
      return {...empty(),persistent:false};
    }
    if (!storageFailed) {
      try {
        fallback = await transaction(update);
      } catch (error) {
        if (error instanceof RangeError || error instanceof TypeError) throw error;
        // file:// storage, incognito mode and quotas vary. Keep confirmed rules
        // for the open tab and let the user save a portable copy.
        storageFailed = true;
      }
    }
    if (storageFailed && update) fallback = profile(update(structuredClone(fallback)));
    return {...structuredClone(fallback),persistent:!storageFailed};
  };
  const task = pending.then(run);
  pending = task.catch(()=>{});
  return task;
}

export async function readPersonalState() { return access(); }
export async function getPersonalTerms() {
  const {enabled,entries} = await readPersonalState();
  return enabled ? entries : [];
}
export async function exportPersonalDictionary() {
  if (globalThis.Pdf4AgentPrivacy?.sensitive) throw unavailable();
  const {entries} = await readPersonalState();
  return {kind:dictionaryKind,version:1,entries};
}
export function replacePersonalEntries(entries) {
  return access(state => ({...state,entries}));
}
// Knowledge4Agent supports edits of unequal length. PP requires one output
// glyph per input glyph, and an existing context-specific rule must not be
// widened by importing a context-free rule for the same word.
export function compatiblePersonalEntries(current,pairs) {
  const known=new Set(current.map(({from})=>from));
  const eligible=[];
  for(const {from,to} of pairs) {
    if(known.has(from) || from===to)continue;
    try {
      eligible.push(validateTerm({from,to,left:'',right:'',count:1}));
      known.add(from);
    } catch(error) {
      if(!(error instanceof TypeError))throw error;
    }
  }
  return eligible;
}
export function appendPersonalEntries(pairs) {
  return access(state=>{
    const next=compatiblePersonalEntries(state.entries,pairs);
    if(next.length!==pairs.length)throw new Error('Dictionary changed');
    if(state.entries.length+next.length>entryLimit)throw new RangeError('Personal dictionary full');
    return {...state,entries:[...next,...state.entries]};
  });
}
export function setPersonalEnabled(enabled) {
  return access(state => ({...state,enabled}));
}
export function removePersonalEntry(entry) {
  const key = termKey(entry);
  return access(state => ({...state,entries:state.entries.filter(item=>termKey(item)!==key)}));
}
export function confirmPersonalEntry(values) {
  const next = validateTerm({...values,count:1});
  return access(state => {
    if (!state.enabled) throw new TypeError('Personal dictionary disabled');
    const match = state.entries.find(item => termKey(item) === termKey(next));
    if (match) match.count = Math.min(999999,match.count + 1);
    else if (state.entries.length >= entryLimit) throw new RangeError('Personal dictionary full');
    else state.entries.unshift(next);
    return state;
  });
}
