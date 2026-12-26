// Generated test video. No sample files, camera, microphone, network or external codec tool.
// Use this inside a trusted Chromium page via page.evaluate(videoFixture).
// Pass a PNG in base64 for 2.5 seconds of that one photo lying still instead.
export async function videoFixture(persistent=false,still) {
  const text=[
    ['第一頁  圖書清單','登記編號  2158','館藏新增紀錄','書名  自然觀察','分類  植物圖鑑','數量  十二本','存放位置  二樓','借閱期限  三十天'],
    ['第二頁  課程資料','課程代碼  3612','春季研習活動','課程  水彩入門','時間  上午九點','地點  第一教室','名額  二十人','需自備畫筆及紙張'],
    ['第三頁  會議紀錄','文件編號  7843','設計討論事項','議題  建築採光','提案  增加天窗','預算  十萬元','決議  通過','下次會議  四月十日']
  ];
  const photo=still && new Image();
  if (photo) {photo.src='data:image/png;base64,'+still;await photo.decode();}
  const width=photo?photo.naturalWidth:1280,height=photo?photo.naturalHeight:960,fps=12,frameCount=photo?30:102;
  function make(w,h) {
    const el=document.createElement('canvas');
    el.width=w;el.height=h;
    return el.getContext('2d');
  }
  const pages=text.map(lines=>{
    const page=make(720,900);
    page.fillStyle='#fcfcfc';page.fillRect(0,0,720,900);
    page.fillStyle='#191919';
    lines.forEach((line,i)=>{
      page.font=(i===0?'bold 54px':'43px')+' "Microsoft JhengHei",sans-serif';
      page.fillText(line,66,108+i*101);
    });
    page.fillRect(66,140,581,3);page.fillRect(66,865,580,2);
    return page.canvas;
  });
  const desk=make(width,height),frame=make(width,height);
  function draw(n) {
    if (photo) {frame.drawImage(photo,0,0);return;}
    const index=Math.floor(n/36), k=n%36;
    desk.fillStyle='#614936';desk.fillRect(0,0,width,height);
    desk.fillStyle='#5e4432';
    for(let y=0;y<height;y+=52)desk.fillRect(0,y,width,2);
    desk.fillStyle='#352a20';desk.fillRect(286,36,720,900);
    desk.drawImage(pages[index],280,30);
    if (k>=30 && index<2) {
      const w=Math.round(720*(k-29)/6);
      desk.drawImage(pages[index+1],720-w,0,w,900,1000-w,30,w,900);
      desk.fillStyle='#bcbcbc';desk.fillRect(992-w,30,20,900);
    }
    // The orange tab intermittently covers page two. Every clear frame on
    // page three has an obstruction. One variant hides the budget throughout.
    if(index===2 || index===1 && (k<10 || k>=22)) {
      const slot=index===2 && persistent?2:k<10?0:k<17?1:k<23?2:3;
      const y=30+108+(3+slot)*101-52;
      desk.fillStyle='#d1885c';desk.beginPath();desk.roundRect(164,y,336,76,36);desk.fill();
    }
    const blur=(k<4 || k>=29)?6:(k<6 || k>=27)?2.3:0;
    frame.filter=blur?'blur('+blur+'px)':'none';
    frame.drawImage(desk.canvas,0,0);
  }

  // A finite-duration, seekable WebM. The timestamps are fixed rather than
  // tied to the machine's speed or to MediaRecorder's wall clock.
  const u32=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
  const bytes=hex=>Uint8Array.from(hex.match(/../g),part=>parseInt(part,16));
  const element=(hex,...children)=>{
    const size=children.reduce((n,v)=>n+(v.size??v.byteLength),0);
    return new Blob([bytes(hex),u32(0x10000000+size),...children]);
  };
  const duration=new DataView(new ArrayBuffer(8));
  duration.setFloat64(0,frameCount/fps*1000);
  const ebml=bytes('1a45dfa39f4286810142f7810142f2810442f381084282847765626d4287810242858102');
  const info=element('1549a966',element('2ad7b1',u32(1000000)),element('4489',duration),
    element('4d80',new Blob(['Pdf4Agent'])),element('5741',new Blob(['Pdf4Agent'])));
  const tracks=element('1654ae6b',element('ae',bytes('d7810173c581018381018685565f565038'),
    element('e0',element('b0',u32(width)),element('ba',u32(height)))));
  const blocks=[bytes('e78100')];
  let problem;
  const encoder=new VideoEncoder({
    output(chunk) {
      const time=Math.round(chunk.timestamp/1000),data=new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      blocks.push(element('a3',new Uint8Array([0x81,time>>8,time,chunk.type==='key'?0x80:0]),data));
    },
    error:e=>{problem=e;}
  });
  try {
    encoder.configure({codec:'vp8',width,height,bitrate:4000000,framerate:fps,hardwareAcceleration:'prefer-software'});
    for(let n=0;n<frameCount;n++) {
      draw(n);
      const sample=new VideoFrame(frame.canvas,{timestamp:Math.round(n*1000000/fps)});
      encoder.encode(sample,{keyFrame:n%6===0});
      sample.close();
      if(encoder.encodeQueueSize>=10)await encoder.flush();
      if(problem)throw problem;
    }
    await encoder.flush();
    if(blocks.length!==frameCount+1)throw Error('Video fixture is incomplete');
  } finally {if(encoder.state!=='closed')encoder.close();}
  const cluster=element('1f43b675',...blocks);
  const file=new Blob([ebml,element('18538067',info,tracks,cluster)],{type:'video/webm'});
  const reader=new FileReader();
  const url=await new Promise((resolve,reject)=>{
    reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);
  });
  return url.split(',')[1];
}
