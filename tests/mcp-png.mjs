import {inflateSync} from 'node:zlib';
/** Independent pixel check for Chromium's non-interlaced 8-bit PNG output. */
export function pngPixels(bytes){
  const b=Buffer.from(bytes);let at=8,width,height,channels;const compressed=[];
  while(at+12<=b.length){const length=b.readUInt32BE(at),type=b.subarray(at+4,at+8).toString(),data=b.subarray(at+8,at+8+length);if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);if(data[8]!==8||![2,6].includes(data[9])||data[12]!==0)throw Error('Expected 8-bit RGB/RGBA non-interlaced PNG.');channels=data[9]===6?4:3;}if(type==='IDAT')compressed.push(data);at+=length+12;if(type==='IEND')break;}
  if(!width||!height||width*height>20000000)throw Error('Unexpected PNG dimensions.');
  const raw=inflateSync(Buffer.concat(compressed)),stride=width*channels,pixels=Buffer.alloc(height*stride);
  const paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c;};
  for(let y=0;y<height;y++){const filter=raw[y*(stride+1)];if(filter>4)throw Error('Invalid PNG row filter.');for(let x=0;x<stride;x++){const a=x>=channels?pixels[y*stride+x-channels]:0,up=y?pixels[(y-1)*stride+x]:0,c=y&&x>=channels?pixels[(y-1)*stride+x-channels]:0;const predicted=filter===0?0:filter===1?a:filter===2?up:filter===3?Math.floor((a+up)/2):paeth(a,up,c);pixels[y*stride+x]=(raw[y*(stride+1)+x+1]+predicted)&255;}}
  let darkPixels=0;for(let i=0;i<pixels.length;i+=channels)if(pixels[i]<150&&pixels[i+1]<150&&pixels[i+2]<150&&(channels===3||pixels[i+3]>128))darkPixels++;
  return {width,height,darkPixels};
}
