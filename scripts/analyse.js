// Analyses new chess.com games with the app's own Stockfish and stores them in data/<user>.json, which the app reads.
// Usage: node scripts/analyse.js spascal   (MAX=n env caps games per run)
const {spawn}=require('child_process'),fs=require('fs'),path=require('path'),{Chess}=require('../lib/chess.js');
const user=(process.argv[2]||'spascal').toLowerCase(),DEPTH=16,MAX=+process.env.MAX||40,root=path.join(__dirname,'..'),file=path.join(root,'data',user+'.json');
const db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
const sf=spawn(process.execPath,[path.join(root,'lib','stockfish-19-lite-single.js')]),send=s=>sf.stdin.write(s+'\n');
let buf='',onLine=()=>{};
sf.stdout.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){onLine(buf.slice(0,i).trim());buf=buf.slice(i+1)}});
// same parsing and scoring as index.html, so stored results match the app's own
function go(fen){return new Promise(res=>{let o={cp:0,mate:null,pv:[]};onLine=l=>{
  if(l.startsWith('info')&&l.includes(' score ')&&!l.includes('bound')){const m=l.match(/score (cp|mate) (-?\d+)/);o={cp:m[1]==='cp'?+m[2]:0,mate:m[1]==='mate'?+m[2]:null,pv:(l.split(' pv ')[1]||'').split(' ').slice(0,10)}}
  else if(l.startsWith('bestmove'))res({...o,best:l.split(' ')[1]})};
  send('position fen '+fen);send(`go depth ${DEPTH} movetime 1500`)})}
function fens(g){const c=new Chess(g.initial_setup||undefined),out=[c.fen()];
  for(const t of g.pgn.split('\n').filter(l=>!l.startsWith('[')).join(' ').replace(/\{[^}]*\}/g,' ').split(/\s+/)){
    const san=t.replace(/^\d+\.+/,'');if(!san||/^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(san))continue;if(!c.move(san,{sloppy:true}))break;out.push(c.fen())}
  return out}
async function analyse(g){const c=new Chess(),ev=[],mt=[],b=[],pv=[];
  for(const fen of fens(g)){c.load(fen);const s=c.turn()==='w'?1:-1;
    if(c.in_checkmate()){ev.push(-s*1e4);mt.push(0);b.push('');pv.push([]);continue}
    if(c.in_stalemate()||c.insufficient_material()){ev.push(0);mt.push(null);b.push('');pv.push([]);continue}
    const r=await go(fen);
    if(r.mate!==null){const m=s*r.mate;mt.push(m);ev.push(Math.sign(m)*(1e4-Math.abs(m)*10))}else{mt.push(null);ev.push(s*r.cp)}
    b.push(r.best==='(none)'?'':r.best);pv.push(r.pv)}
  return{d:DEPTH,ev,mt,b,pv}}
async function getJson(u){const r=await fetch(u,{headers:{'User-Agent':'chess-coach'}});if(!r.ok)throw new Error(r.status+' '+u);return r.json()}
(async()=>{send('uci');send('setoption name Hash value 64');
  const {archives}=await getJson(`https://api.chess.com/pub/player/${user}/games/archives`),games=[];
  for(const a of archives.slice(-2))games.push(...(await getJson(a)).games.filter(g=>g.rules==='chess'&&g.pgn&&!db[g.url]));
  games.sort((a,b)=>b.end_time-a.end_time);fs.mkdirSync(path.dirname(file),{recursive:true});
  for(const g of games.slice(0,MAX)){db[g.url]=await analyse(g);fs.writeFileSync(file,JSON.stringify(db));console.log('analysed',g.url)}
  const left=Math.max(0,games.length-MAX);console.log(`${Math.min(games.length,MAX)} new, ${left} left`);
  if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,`left=${left}\n`);sf.kill()})().catch(e=>{console.error(e);sf.kill();process.exit(1)});
