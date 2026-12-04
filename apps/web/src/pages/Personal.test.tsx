import { expect,it,vi } from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ReactNode} from 'react';
vi.mock('../lib/context',()=>({useApp:()=>({settings:{name:''}})}));
vi.mock('../lib/auth',()=>({useAccount:()=>({checking:false,session:null,localAccount:null})}));
vi.mock('../lib/use-reading-profile',()=>({useReadingProfile:()=>({profile:{version:'reading-v2',level:'B1'}})}));
vi.mock('dexie-react-hooks',()=>({useLiveQuery:()=>({shelf:[]})}));
vi.mock('../components/LocalReadingTime',()=>({GuestReadingTime:()=>null}));
vi.mock('../components/AccountPanel',()=>({AccountPanel:()=>null}));
vi.mock('@tanstack/react-router',()=>({useNavigate:()=>vi.fn(),Link:({children,to,...props}:{children:ReactNode;to:string})=><a href={to} {...props}>{children}</a>}));
import {Profile} from './Personal';
it('keeps only a compact level link in profile with no recommendation cards or rollout copy',()=>{
 const html=renderToStaticMarkup(<Profile/>);
 expect(html).toContain('Мой уровень · B1');expect(html).toContain('Проверить уровень чтения');
 for(const unwanted of ['Оригиналы на пробу','Предварительный уровень чтения','Уровень и подбор книг','Посмотреть образец','/book/pg-1661']) expect(html).not.toContain(unwanted);
});
