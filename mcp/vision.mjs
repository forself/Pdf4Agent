import {randomInt,randomUUID} from 'node:crypto';
import {PolicyError} from './paths.mjs';
import {positions,refusal} from '../api/ops/sight.js';

const letters='ACDEFHJKLMNPQRTUVWXY34679',colours={red:'#b3261e',green:'#1b6e3c',blue:'#1f4fa3',orange:'#a85800'};
const maximum=3,lifetime=600000;
const code=()=>Array.from({length:5},()=>letters[randomInt(letters.length)]).join('');

// Runs in the engine page. The codes exist only in these pixels and in this process.
function draw(boxes){
  const canvas=document.createElement('canvas');canvas.width=720;canvas.height=420;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#f3f1ea';ctx.fillRect(0,0,720,420);
  boxes.forEach(({text,fill,tilt},i)=>{
    ctx.save();ctx.translate(190+340*(i%2),112+196*Math.floor(i/2));ctx.rotate(tilt);
    ctx.fillStyle=fill;ctx.fillRect(-150,-72,300,144);
    ctx.fillStyle='#fff';ctx.font='bold 58px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,0,0);
    ctx.restore();
  });
  return canvas.toDataURL('image/png').split(',')[1];
}
/** One picture test per agent. A pass gives a handle, because one server can
 *  serve several agents and the current protocol has no session to remember. */
export class VisionGate {
  constructor(){this.tests=new Map();this.passed=new Set();this.issued=new Set();this.failures=0;}
  locked(){return this.failures>=maximum;}
  unavailable(){return new PolicyError('VISION_UNAVAILABLE','The picture test was not passed in '+maximum+' tries, so tools that need vision stay off until this MCP server restarts. Do not retry. Use the text-based tools instead.');}
  async open(engine,signal){
    if(this.locked())throw this.unavailable();
    // An unanswered test counts as a try, so asking again and again also stops.
    this.failures++;
    const order=Object.entries(colours).map(value=>({value,sort:randomInt(1e6)})).sort((a,b)=>a.sort-b.sort).map(o=>o.value);
    const boxes=order.map(([colour,fill])=>({colour,fill,text:code(),tilt:(randomInt(13)-6)/100})),target=boxes[randomInt(4)],id=randomUUID();
    await engine.ready();signal.throwIfAborted();
    const data=await engine.evaluate(`(${draw})(${JSON.stringify(boxes.map(({fill,text,tilt})=>({fill,text,tilt})))})`);
    this.tests.set(id,{answer:target.text,expires:Date.now()+lifetime});
    return {image:{type:'image',data,mimeType:'image/png'},value:{ok:true,challenge:id,question:`Read the five characters in the ${target.colour} box and call vision-check again with this challenge and your answer.`,
      triesLeft:maximum-this.failures,note:'If you cannot see the picture, do not answer or guess. Use tools that do not need vision.'}};
  }
  answer({challenge,answer}){
    const test=this.tests.get(challenge);this.tests.delete(challenge);
    if(test&&test.expires>Date.now()&&answer.toUpperCase().replace(/[^A-Z0-9]/g,'')===test.answer){
      this.failures=0;const visionToken=randomUUID();this.passed.add(visionToken);
      return {ok:true,visionToken,note:'Pass visionToken with every call that needs vision. It is valid until this MCP server stops.'};
    }
    if(this.locked())throw this.unavailable();
    throw new PolicyError('VISION_FAILED',`${test?'That is not the code in the picture.':'This test is unknown, expired or already answered.'} ${maximum-this.failures} new test(s) left. If you cannot see images, stop here and use the text-based tools.`);
  }
  /** Remember numbers that this server measured, so that passing them on needs no eyes. */
  remember(images=[]){for(const {corners,imageCuts} of images)for(const list of [corners,imageCuts?.x,imageCuts?.y])if(list?.length)this.issued.add(JSON.stringify(list));}
  /** Refuse before any file is read. Returns false when the page text still has to be checked. */
  check(entry,{options,visionToken,coordinatesFrom}){
    if(this.passed.has(visionToken))return true;
    const needed=()=>this.locked()?this.unavailable():refusal(entry.id,visionToken?'the visionToken is not valid':'');
    if(entry.vision==='required')throw needed();
    if(coordinatesFrom==='user')return true;
    const {pictures,targets}=positions(entry.id,options);
    if(pictures.some(list=>!this.issued.has(JSON.stringify(list))))throw needed();
    return !targets.length;
  }
}
