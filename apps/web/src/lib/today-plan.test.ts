import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { LocalDatabase } from './db';
import { chooseDailyGoal, ensureDailyGoal, goalDay } from './daily-goal';
import { latestReadingPosition, loadTodayPlan } from './today-plan';
import { pickWord, savePhrase } from './reader-phrases';
import { actOnReview, startReview } from './vocabulary-review';
import type { Book } from './books';
const stores: LocalDatabase[]=[];
const now=new Date('2026-12-02T12:00:00Z');
function store(scope:'guest'|`account:${string}`='guest'){const db=new LocalDatabase(`today-${stores.length}`,scope);stores.push(db);return db;}
afterEach(async()=>{for(const db of stores)await db.delete();stores.length=0;});
async function word(db:LocalDatabase,translated=true){return savePhrase({...pickWord('A river bank.',8,'p')!,bookId:'book',version:'1',chapter:0,learningStatus:'learning',translated:translated?{text:'bank',sentence:'A river bank.',translation:'берег',sentenceTranslation:'Берег реки.',provider:'mymemory-v1'}:undefined},db);}
it('uses real reading time and the existing goal without moving tomorrow changes to today',async()=>{
 const db=store();await ensureDailyGoal(db,now,'UTC');await chooseDailyGoal(db,5,now);
 await db.sessions.put({id:'s',bookId:'book',day:'2026-12-02',seconds:120});
 await db.sessions.put({id:'old',bookId:'book',day:'2026-12-01',seconds:8000});
 expect(await loadTodayPlan(db,now)).toMatchObject({minutes:20,seconds:120,remainingSeconds:1080,readingComplete:false,answers:0});
 expect(await loadTodayPlan(db,new Date('2026-12-03T12:00:00Z'))).toMatchObject({minutes:5,seconds:0,remainingSeconds:300});
 await db.sessions.update('s',{seconds:1200});
 expect(await loadTodayPlan(db,now)).toMatchObject({readingComplete:true,remainingSeconds:0});
});
it('separates review answers from minutes and distinct words from attempts; resumes a retry',async()=>{
 const db=store();await word(db);const session=await startReview(db,now.getTime());
 expect(await loadTodayPlan(db,now)).toMatchObject({remaining:1,active:true,answers:0,words:0});
 await actOnReview(db,session.sessionId,0,'reveal',now.getTime());await actOnReview(db,session.sessionId,0,'again',now.getTime());
 expect(await loadTodayPlan(db,now)).toMatchObject({remaining:1,active:true,answers:1,words:1,seconds:0});
 await actOnReview(db,session.sessionId,1,'reveal',now.getTime());await actOnReview(db,session.sessionId,1,'remember',now.getTime());
 const result=await loadTodayPlan(db,now);
 expect(result).toMatchObject({remaining:0,active:false,answers:2,words:1,seconds:0});expect(result.nextDueAt).toBe(now.getTime()+86400000);
 expect(await db.outbox.count()).toBe(0);
});
it('keeps guest and account activity separate and reports untranslated words without making cards',async()=>{
 const guest=store();const a=store('account:a');const b=store('account:b');await word(a,false);
 const day=goalDay(Intl.DateTimeFormat().resolvedOptions().timeZone,now);
 await a.sessions.put({id:'a',bookId:'book',day,seconds:30});
 expect(await loadTodayPlan(a,now)).toMatchObject({scope:'account:a',seconds:30,remaining:0,missingTranslation:1});
 for(const source of[guest,b])expect(await loadTodayPlan(source,now)).toMatchObject({seconds:0,answers:0,missingTranslation:0});
});
it('chooses the latest available edition position in the owning database',async()=>{
 const db=store();const other=store('account:b');
 const books=[{id:'a',version:'1'},{id:'b',version:'1'}] as Book[];
 const base={chapter:1,paragraph:'p',offset:0,version:'1'};
 await db.positions.bulkPut([{...base,bookId:'a',updatedAt:'2026-12-01T10:00:00Z'},{...base,bookId:'b',updatedAt:'2026-12-02T10:00:00Z'},{...base,bookId:'missing',updatedAt:'2026-12-03T10:00:00Z'}]);
 expect((await latestReadingPosition(db,books))?.bookId).toBe('b');
 expect(await latestReadingPosition(other,books)).toBeUndefined();
 expect((await latestReadingPosition(db,[{id:'a',version:'1'},{id:'b',version:'2'}] as Book[]))?.bookId).toBe('a');
});
