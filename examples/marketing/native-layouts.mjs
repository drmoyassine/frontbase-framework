// First-party website seed. These are ordinary Builder documents. Only the
// installation tool imports this module. The serving path cannot read draft seeds.
import { starter, info } from './site.mjs';
let next=0;
const item=(type,props,children)=>({type,id:'fb-site-'+(++next),props,...(children?{children}:{})});
const group=(className,...children)=>item('Container',{className},children);
const link=(text,href,className='')=>item('Link',{text,href,className,underline:false,color:className.includes('primary')?'white':'inherit'});
const text=(content,className='')=>item('Text',{content,className});
const h=(content,level='h2')=>item('Heading',{content,level});
function page(slug,name,title,description,...content){
  return {slug,name,title,description,home:slug==='home',layoutData:{root:{},content:[
    group('site-head',group('nav wrap',link('Frontbase','/','brand'),group('site-nav',link('Docs','/docs'),link('Pricing','/pricing'),link('Roadmap','/roadmap'),link('GitHub','/source')),link('Sign in ↗','https://app.frontbase.dev/admin/login','btn primary sign-in'))),
    group('wrap site-main',...content),
    group('wrap site-foot',text('Frontbase','wordmark'),link('Changelog','/changelog'),link('Support','/support'),link('Privacy','/privacy'),link('Terms','/terms'),link('License','https://github.com/drmoyassine/frontbase-framework/blob/main/LICENSE')),
  ]}};
}
export function websitePages(){
  next=0;
  return [
    page('home','Homepage','Frontbase — Visual app builder and open-source framework',starter[1][1],
      group('hero',group('intro',text('Open source · Developer preview','eyebrow'),h(starter[0][1],'h1'),text(starter[1][1],'prose'),
        group('actions',link('Try Frontbase Cloud →','https://frontbase.app/signup','btn primary'),link('Self-host','/self-host','btn secondary')),
        text('Cloud preview · Apache 2.0 framework','note')),
        item('Embed',{title:'Interactive example',src:'https://frontbase.dev/example-preview',embedType:'iframe',sandbox:'allow-scripts',height:'470px',width:'100%',loading:'eager'})),
      group('more',...[0,1,2].map(i=>group('feature',text('0'+(i+1),'n'),h(starter[2+i*2][1]),text(starter[3+i*2][1],'prose'))))),
    ...Object.entries(info).map(([path,[name,...copy]])=>page(path.slice(1),name,name+' · Frontbase',copy[1],
      group('article',h(name,'h1'),...copy.map((part,i)=>i%2?text(part,'prose'):h(part)),link('Back to Frontbase','/','btn primary actions')))),
  ];
}