const json = (body, status=200) => new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json','access-control-allow-origin':'*'}});
const id = () => crypto.randomUUID();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null,{headers:{'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,DELETE,OPTIONS','access-control-allow-headers':'content-type'}});
    if (url.pathname === '/api/session' && request.method === 'POST') return json({sessionToken:id(), websocketUrl:url.origin.replace(/^http/,'ws')+'/ws/main'});
    if (url.pathname === '/api/rooms/main/join' && request.method === 'POST') return json({roomId:'main',roomName:'Main Room',roomType:'main',accessToken:id(),websocketUrl:url.origin.replace(/^http/,'ws')+'/ws/main'});
    if (url.pathname === '/api/rooms/create' && request.method === 'POST') { const b=await request.json().catch(()=>({})); const roomId=id().slice(0,12); return json({roomId,roomName:roomId,roomType:b.type==='private'?'private':'open',accessToken:id(),invitation:b.type==='private'?roomId+'.'+id():null}); }
    if (url.pathname === '/api/rooms/join' && request.method === 'POST') { const b=await request.json().catch(()=>({})); if(!b.roomId) return json({error:'roomId required'},400); if(b.accessToken && b.accessToken.indexOf('.')<0 && b.roomId !== 'main') return json({error:'valid invitation required'},403); return json({roomId:b.roomId,roomName:b.roomId,roomType:'open',accessToken:b.accessToken||id(),websocketUrl:url.origin.replace(/^http/,'ws')+'/ws/'+encodeURIComponent(b.roomId)}); }
    if (url.pathname.startsWith('/api/rooms/') && request.method === 'POST') return json({ok:true});
    if (url.pathname === '/api/messages/send' && request.method === 'POST') return json({ok:true});
    if (url.pathname === '/api/voice/session' && request.method === 'POST') return json({error:'SFU credentials are not configured'},501);
    if (url.pathname === '/api/voice/leave' && request.method === 'POST') return json({ok:true});
    if (url.pathname.startsWith('/api/transfers/')) return json({error:'Temporary relay is not configured'},501);
    if (url.pathname === '/ws/main' || url.pathname.startsWith('/ws/')) { if(request.headers.get('Upgrade') !== 'websocket') return json({error:'websocket required'},426); const pair = new WebSocketPair(); pair[1].accept(); pair[1].send(JSON.stringify({type:'room-state',participants:[]})); return new Response(null,{status:101,webSocket:pair[0]}); }
    return json({error:'not found'},404);
  }
};

export class MainRoom { async fetch(request){ return new Response('MainRoom'); } }
export class Room { async fetch(request){ return new Response('Room'); } }
export class FileTransfer { async fetch(request){ return new Response('FileTransfer'); } }
