import path from "node:path";
import fs from "node:fs";
import { Engine } from "../src/main/engine.ts";
import type { Selection } from "../src/ai/model.ts";
import { scenarios } from "../src/ai/scenarios.ts";
export const instructions =
  "Верни внешний вид бокового меню из первой версии, сохрани новые пункты меню и функциональность третьей версии. Не нарушай текущую навигацию и управление состоянием.";
export const sidebar = "src/navigation/Sidebar.tsx";
export function fixture() {
  const root = fs.mkdtempSync(path.resolve(".test-ai-")),
    dir = path.join(root, "Orbit"),
    vault = path.join(root, "profile", "vault");
  function write(n: string, data: string) {
    fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
    fs.writeFileSync(path.join(dir, n), data);
  }
  write(
    "package.json",
    JSON.stringify({
      name: "orbit",
      dependencies: { react: "19", "react-dom": "19", tailwindcss: "4" },
    }),
  );
  write(
    "tsconfig.json",
    '{"compilerOptions":{"jsx":"react-jsx","baseUrl":".","paths":{"@/*":["src/*"]}}}',
  );
  write(
    "index.html",
    '<div id="root"></div><script type="module" src="/src/main.tsx"></script>',
  );
  write(
    "src/main.tsx",
    'import {createRoot} from "react-dom/client"; import App from "./App"; createRoot(document.getElementById("root")!).render(<App/>);',
  );
  write(
    "src/assets/logo.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13" fill="#9469ff"/></svg>',
  );
  write(
    "src/navigation/Navigation.tsx",
    `import type {Route} from "@/types"
export function Navigation({items,path,go}:{items:Route[],path:string,go:(s:string)=>void}){
 return <nav>{items.map(item=><button key={item.url} aria-current={path===item.url?"page":undefined} onClick={()=>go(item.url)}>{item.label}</button>)}</nav>
}`,
  );
  write(
    "src/navigation/index.ts",
    'export {default as Sidebar} from "./Sidebar"',
  );
  write(
    "src/hooks/useSession.ts",
    `import {useState} from "react"
export function useSession(){
 const [user,setUser]=useState({name:"Maria",team:"Studio",unread:4})
 return {user,readAll:()=>setUser({...user,unread:0})}
}`,
  );
  write(
    "src/App.tsx",
    `import {Sidebar} from "./navigation"
import {useState} from "react"
import {Header, Dashboard, Settings, Profile, Inbox} from "./screens"
export default function App(){
 const [path,go]=useState("/")
 return <main><Sidebar path={path} go={go}/><section><Header/>{path==="/settings"?<Settings/>:path==="/profile"?<Profile/>:path==="/inbox"?<Inbox/>:<Dashboard/>}</section></main>
}`,
  );
  write(
    "src/screens.tsx",
    `import React,{memo,forwardRef} from "react"
export const Search=forwardRef<HTMLInputElement>((_,ref)=><input ref={ref} type="search" placeholder="Search projects" />)
export const Header=memo(()=> <header><h1>Orbit</h1><Search/></header>)
export const Modal=()=> <dialog>Invite a colleague</dialog>
export const ContactForm=()=> <form><input type="email"/><button>Invite</button></form>
export class Table extends React.Component{render(){return <table><tbody><tr><td>Workspace</td></tr></tbody></table>}}
export const Dashboard=()=> <section className="grid gap-4"><Table/><Modal/></section>
export const Settings=()=> <section><ContactForm/></section>
export function Profile(){return <article>Maria · Studio</article>}
export const Inbox=()=> <section>Notifications</section>`,
  );
  for (const item of [
    "Billing",
    "Team",
    "Board",
    "Projects",
    "Members",
    "Reports",
    "Activity",
    "Help",
    "Archive",
    "Calendar",
    "Tasks",
    "Library",
  ])
    write(
      "src/pages/" + item + ".tsx",
      "export default function " +
        item +
        "(){return <section><h2>" +
        item +
        "</h2><a href='/'>Orbit</a></section>}",
    );
  write("private/cache.ts", "export const privateExample = 13");
  write(".env", "KEY=fake");
  const e = new Engine(vault),
    id = e.run({ op: "add", path: dir }) as number;
  for (const n of [1, 2, 3]) {
    write(
      "src/types.ts",
      "export interface Route {url:string; label:string}\nexport interface SidebarProps {path:string; go:(url:string)=>void;" +
        (n === 3 ? " compact?:boolean;" : "") +
        "}",
    );
    write(
      "src/navigation/Sidebar.module.scss",
      n === 1
        ? `.rail { width: 248px; display:flex; flex-direction:column; gap:24px;
 background:#191830; color:#f6f4ff; border-radius:20px; padding:24px 16px;
 nav { display:grid; gap:6px; }
 button { text-align:left; background:transparent; color:inherit; border:0; border-radius:10px; padding:12px; }
 button[aria-current="page"] { background:#7952df; font-weight:600; }
 button:focus-visible {outline:2px solid #b69fff}
}`
        : ".rail { display:flex; flex-direction:column; width:200px; padding:10px; background:white; color:#25252f; }",
    );
    write(
      sidebar,
      `import { Navigation } from "./Navigation"
import type { SidebarProps, Route } from "@/types"
import styles from "./Sidebar.module.scss"
import logo from "@/assets/logo.svg"
${n === 3 ? 'import { useSession } from "@/hooks/useSession"' : ""}
const items: Route[] = [
 {url:"/",label:"Обзор"}, {url:"/settings",label:"Настройки"},
 ${n === 3 ? '{url:"/profile",label:"Профиль"}, {url:"/inbox",label:"Уведомления"},' : ""}
]
export default function Sidebar({path,go${n === 3 ? ",compact" : ""}}: SidebarProps){
 ${n === 3 ? "const {user,readAll}=useSession()" : ""}
 return <aside className={styles.rail}>
   ${n === 1 ? '<div><img src={logo} alt=""/> Orbit Studio</div>' : '<img src={logo} alt="Orbit"/>'}
   <Navigation items={items} path={path} go={go}/>
   ${n === 3 ? "<button onClick={readAll}>{!compact && user.name} · {user.unread}</button>" : ""}
 </aside>
}`,
    );
    e.capture(
      id,
      ["", "Исходный дизайн", "Компактная панель", "Профиль и уведомления"][n],
    );
  }
  const selection: Selection = {
    from: { id, shot: 1 },
    to: { id, shot: 3 },
    files: [sidebar],
    symbol: "Sidebar",
    depth: 1,
    omit: [],
    mode: "smart",
    budget: 32768,
    template: scenarios[0][2],
    instructions,
    profile: "Codex",
    en: false,
  };
  return { root, dir, vault, id, e, selection, write };
}
