import { connect } from 'node:net';

function fail(code){const e=new Error(code);e.code=code;throw e;}
export function createClamAvScanner({env=process.env,connectImpl=connect,timeoutMs=30000,maxBytes=52428800}={}){
 const host=env.CLAMAV_HOST;const port=Number(env.CLAMAV_PORT??3310);
 const privateIPv4=typeof host==='string'&&(/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host));const privateName=typeof host==='string'&&(!host.includes('.')||host.endsWith('.internal')||host.endsWith('.local')||host==='localhost');if(typeof host!=='string'||! /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(host)||host.includes('..')||(!privateIPv4&&!privateName)||!Number.isInteger(port)||port<1||port>65535) return null;
 return {name:'clamav',scan(buffer,{signal}={}){if(!Buffer.isBuffer(buffer)||buffer.length===0||buffer.length>maxBytes)fail('CLAMAV_INPUT_SIZE_INVALID');return new Promise(resolve=>{
  const socket=connectImpl({host,port});let response=Buffer.alloc(0),settled=false;
  const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);socket.destroy();resolve(result)};
  const abort=()=>finish({status:'error',errorCode:'SCANNER_ABORTED'});
  const timer=setTimeout(()=>finish({status:'error',errorCode:'SCANNER_TIMEOUT'}),timeoutMs);
  signal?.addEventListener('abort',abort,{once:true});
  socket.on('connect',()=>{try{socket.write(Buffer.from('zINSTREAM\0'));const chunkSize=1024*1024;for(let offset=0;offset<buffer.length;offset+=chunkSize){const chunk=buffer.subarray(offset,Math.min(buffer.length,offset+chunkSize));const size=Buffer.alloc(4);size.writeUInt32BE(chunk.length);socket.write(size);socket.write(chunk);}const end=Buffer.alloc(4);end.writeUInt32BE(0);socket.end(end);}catch{finish({status:'error',errorCode:'SCANNER_WRITE_FAILED'});}});
  socket.on('data',chunk=>{response=Buffer.concat([response,chunk]);if(response.length>4096)return finish({status:'error',errorCode:'SCANNER_RESPONSE_TOO_LARGE'});const text=response.toString('utf8');if(/\bOK\s*$/.test(text))return finish({status:'clean'});const found=text.match(/:\s*(.+)\s+FOUND\s*$/);if(found)return finish({status:'infected',threatName:found[1].slice(0,200)});if(/\bERROR\s*$/.test(text))return finish({status:'error',errorCode:'CLAMAV_SCAN_ERROR'});});
  socket.on('error',()=>finish({status:'error',errorCode:'SCANNER_UNAVAILABLE'}));socket.on('close',()=>{if(!settled)finish({status:'error',errorCode:'SCANNER_EMPTY_RESPONSE'});});
 });}};
}
