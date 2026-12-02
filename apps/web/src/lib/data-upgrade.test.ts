import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it } from 'vitest';
import { LocalDatabase, type OperationScope } from './db';
import { startReview, actOnReview } from './vocabulary-review';
import { saveReadingProfile, questions } from './reading-placement';
const databases:LocalDatabase[]=[];
const legacySchema={settings:'id',positions:'bookId',bookmarks:'id, bookId',shelf:'bookId',downloads:'bookId',sessions:'id, day, bookId',positionHistory:'id, bookId, [bookId+version]',outbox:'id, sequence, [entity+state]',metadata:'id',positionChoices:'bookId',bookmarkChoices:'id',coverage:'[bookId+version+paragraph], [bookId+version]',dailyGoals:'id',guestTimeImports:'id',phrases:'id, bookId, [bookId+version]'};
afterEach(async()=>{for(const db of databases)await db.delete();databases.length=0;});
for(const version of [9,10])for(const scope of ['guest','account:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'] as OperationScope[]){
 it(`preserves every legacy table upgrading v${version} to v11 in ${scope}`,async()=>{
  const name=`upgrade-${version}-${scope}`;const old=new Dexie(name);
  old.version(version).stores(version===9?legacySchema:{...legacySchema,reviewSessions:'id',reviewAnswers:'id, phraseId, reviewedAt'});
  const position={bookId:'book',version:'1',chapter:2,paragraph:'p',offset:.35,updatedAt:'2026-12-01T10:00:00Z'};
  const phrase={...position,id:'word',text:'bank',context:'A bank.',start:2,end:6,createdAt:position.updatedAt,learningStatus:'learning',translated:{text:'bank',sentence:'A bank.',translation:'берег',sentenceTranslation:'Берег.',provider:'mymemory-v1'}};
  const snapshots:Record<string,object[]>={
   settings:[{id:'local',theme:'dark',name:'Reader',onboarded:true,currentBook:'book',fontSize:20,font:'serif',lineHeight:1.9}],positions:[position],bookmarks:[{...position,id:'bookmark',label:'Keep'}],shelf:[{bookId:'book'}],downloads:[{bookId:'book',version:'1',hash:'verified',bytes:100}],sessions:[{id:'reading',bookId:'book',day:'2026-12-01',seconds:120}],
   positionHistory:[{...position,id:'previous',version:'old'}],outbox:[{id:'pending',scope,sequence:1,entity:'position:book',state:'pending',formatVersion:1,deviceId:'device',change:{type:'position.put',key:'book',value:position}},{id:'sending',scope,sequence:2,entity:'bookmark:bookmark',state:'sending',formatVersion:1,deviceId:'device',change:{type:'bookmark.put',key:'bookmark',value:{...position,id:'bookmark',label:'Keep'}}}],metadata:[{id:'device',deviceId:'device',sequence:2}],positionChoices:[{bookId:'book',choice:position,coveredPositionOperationIds:['pending']}],bookmarkChoices:[{id:'bookmark',change:{},conflict:true,coveredOperationIds:['sending']}],coverage:[{bookId:'book',version:'1',paragraph:'p',milliseconds:1234}],dailyGoals:[{id:'local',timeZone:'UTC',changes:[{from:'2026-12-01',minutes:20},{from:'2026-12-03',minutes:10}]}],guestTimeImports:[{id:'local',entries:[]}],phrases:[phrase],
  };
  if(version===10){snapshots.phrases=[{...phrase,review:{version:'ladder-v1',level:2,dueAt:1}}];snapshots.reviewSessions=[{id:'active',sessionId:'session',createdAt:1,queue:[{phraseId:'word',retry:true}],cursor:0,revealed:true}];snapshots.reviewAnswers=[{id:'session:old',sessionId:'session',phraseId:'word',reviewedAt:1,rating:'again',isNew:true,version:'ladder-v1',after:{version:'ladder-v1',level:0,dueAt:600001}}];}
  for(const [table,rows]of Object.entries(snapshots))await old.table(table).bulkPut(rows);
  old.close();const db=new LocalDatabase(name,scope);databases.push(db);await db.open();
  for(const [table,rows]of Object.entries(snapshots))expect(await db.table(table).toArray(),table).toEqual(rows);
  expect(db.verno).toBe(11);expect(await db.readingProfiles.count()).toBe(0);
  const session=await startReview(db);await actOnReview(db,session.sessionId,session.cursor,'reveal');await actOnReview(db,session.sessionId,session.cursor,'remember');
  const profile=await saveReadingProfile(questions.map(q=>q.correct),'','any',db);
  const state={phrase:await db.phrases.get('word'),session:await db.reviewSessions.get('active'),answers:await db.reviewAnswers.toArray()};
  db.close();await db.open();
  expect(await db.phrases.get('word')).toEqual(state.phrase);expect(await db.reviewSessions.get('active')).toEqual(state.session);expect(await db.reviewAnswers.toArray()).toEqual(state.answers);expect(await db.readingProfiles.get('reading')).toEqual(profile);
  expect(await db.outbox.toArray()).toEqual(snapshots.outbox);expect(await db.positions.get('book')).toEqual(position);
 });
}
