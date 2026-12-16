import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

// On Windows, Edge may report the completed download just before another
// process releases its file handle. Only retry opening this same file.
export async function downloadBytes(download){
  const path=await download.path();
  for(let attempt=0;;attempt++){
    try{return await readFile(path);}
    catch(error){
      if(process.platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(error.code)||attempt>=15)throw error;
      if(!attempt)console.log('Waiting for a Windows download handle to close',error.code);
      await delay(200);
    }
  }
}
