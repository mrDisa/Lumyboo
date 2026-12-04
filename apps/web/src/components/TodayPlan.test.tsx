import { beforeEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import type { LocalDatabase } from '../lib/db';
const state=vi.hoisted(()=>({snapshot:undefined as unknown}));
vi.mock('dexie-react-hooks',()=>({useLiveQuery:()=>state.snapshot}));
vi.mock('@tanstack/react-router',()=>({Link:({to,params,children,...props}:{to:string;params?:{bookId:string};children?:ReactNode})=><a {...props} href={to.replace('$bookId',params?.bookId??'')}>{children}</a>}));
import { TodayPlan } from './TodayPlan';
const data={scope:'guest',minutes:20,seconds:0,remainingSeconds:1200,readingComplete:false,remaining:2,active:false,answers:0,words:0,missingTranslation:0};
function markup(scope='guest'){return renderToStaticMarkup(<TodayPlan store={{scope} as LocalDatabase} bookId="book" continuing />);}
beforeEach(()=>{state.snapshot={data:{...data},error:false};});
it('shows actual reading and review separately with correct guest links',()=>{
 const html=markup();expect(html).toContain('0 мин');expect(html).toContain('Ответов сегодня: 0');expect(html).toContain('разных слов: 0');expect(html).toContain('href="/read/book"');expect(html).toContain('href="/vocabulary"');expect(html).not.toContain('Цель чтения на этом устройстве выполнена');
});
it('routes account reading correctly and rejects a retained snapshot from another scope',()=>{
 state.snapshot={data:{...data,scope:'account:a',readingComplete:true,remainingSeconds:0,seconds:1200,active:true},error:false};
 expect(markup('account:a')).toContain('href="/account/read/book"');expect(markup('account:a')).toContain('Продолжить повторение');
 expect(markup('account:b')).not.toContain('1200');expect(markup('account:b')).not.toContain('/vocabulary');
});
it('does not turn a storage error or loading state into completed activity',()=>{
 state.snapshot={error:true};expect(markup()).toContain('Не удалось загрузить план');expect(markup()).not.toContain('Сегодня можно выдохнуть');
 state.snapshot=undefined;expect(markup()).toContain('Собираем план');
});
it('keeps the home overview compact with one reading action outside it and only due review inside',()=>{
 let html=renderToStaticMarkup(<TodayPlan store={{scope:'guest'} as LocalDatabase} bookId="book" continuing compact/>);
 expect(html).toContain('Минуты чтения сегодня');expect(html).toContain('href="/vocabulary"');expect(html).not.toContain('href="/read/book"');expect(html).not.toContain('Ответов сегодня');
 state.snapshot={data:{...data,remaining:0,active:false},error:false};
 html=renderToStaticMarkup(<TodayPlan store={{scope:'guest'} as LocalDatabase} bookId="book" continuing compact/>);
 expect(html).not.toContain('href="/vocabulary"');expect(html).not.toContain('Сейчас нет назначенных карточек');
});
