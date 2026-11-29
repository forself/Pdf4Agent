/** Minimal Chromium DevTools transport; Node's built-in WebSocket, no npm runtime. */
export class CDP {
  constructor(url){ this.url=url; this.serial=0;this.pending=new Map();this.listeners=new Set(); }
  async connect(){
    this.socket=new WebSocket(this.url);
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Browser debugging connection timed out.')),10000);this.socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});this.socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Cannot connect to the local browser.'));},{once:true});});
    this.socket.addEventListener('message',event=>{let packet;try{packet=JSON.parse(event.data);}catch{return;}if(packet.id){const p=this.pending.get(packet.id);if(!p)return;this.pending.delete(packet.id);clearTimeout(p.timer);packet.error?p.reject(new Error(packet.error.message)):p.resolve(packet.result);}else{for(const listener of this.listeners) Promise.resolve(listener(packet)).catch(()=>{});}});
    this.socket.addEventListener('close',()=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('Local browser disconnected.'));}this.pending.clear();});
    return this;
  }
  on(listener){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  send(method,params={},sessionId,timeout=30000){
    if(this.socket.readyState!==WebSocket.OPEN) return Promise.reject(new Error('Local browser is not connected.'));
    const id=++this.serial;
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`Browser operation timed out: ${method}`));},timeout);this.pending.set(id,{resolve,reject,timer});this.socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
  }
  close(){this.socket?.close();}
}
