import { beforeEach, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
const state=vi.hoisted(()=>({account:{checking:false,error:null,session:null,localAccount:null} as Record<string,unknown>}));
vi.mock('../lib/auth',()=>({useAccount:()=>state.account}));
vi.mock('./VocabularyReview',()=>({VocabularyReview:({store}:{store:{scope:string}})=><div data-vocabulary-scope={store.scope}/> }));
vi.mock('@tanstack/react-router',()=>({Link:({children,to,...props}:{children:ReactNode;to:string})=><a href={to} {...props}>{children}</a>}));
import { Vocabulary } from './Vocabulary';
const owner='11111111-1111-4111-8111-111111111111';
beforeEach(()=>{state.account={checking:false,error:null,session:null,localAccount:null};});
it('opens guest vocabulary when signed out and the current account vocabulary after signing in',()=>{
 expect(renderToStaticMarkup(<Vocabulary/>)).toContain('data-vocabulary-scope="guest"');
 state.account.session={user:{id:owner}};
 expect(renderToStaticMarkup(<Vocabulary/>)).toContain(`data-vocabulary-scope="account:${owner}"`);
});
it('keeps vocabulary hidden during unresolved authentication and supports an authorized local account',()=>{
 state.account.checking=true;
 expect(renderToStaticMarkup(<Vocabulary/>)).not.toContain('data-vocabulary-scope');
 state.account.checking=false;state.account.error=new Error('offline');
 expect(renderToStaticMarkup(<Vocabulary/>)).toContain('Проверить вход');
 expect(renderToStaticMarkup(<Vocabulary/>)).not.toContain('data-vocabulary-scope');
 state.account.localAccount={id:owner};
 expect(renderToStaticMarkup(<Vocabulary/>)).toContain(`data-vocabulary-scope="account:${owner}"`);
});
