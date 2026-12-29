import path from "node:path";
import fs from "node:fs";
import http from "node:http";
import { build } from "vite";
import { Engine } from "../src/main/engine.ts";
import { sidebar } from "./aiFixture.ts";

export async function orbit() {
  const root = fs.mkdtempSync(path.resolve(".test-picker-"));
  const dir = path.join(root, "Orbit"),
    profile = path.join(root, "profile");
  function write(name, text) {
    const f = path.join(dir, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
  write(
    "index.html",
    '<html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body style="margin:0"><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
  );
  write(
    "package.json",
    '{"name":"orbit","dependencies":{"react":"19","react-dom":"19"}}',
  );
  write(
    "src/main.tsx",
    `import React from "react"
 import {createRoot} from "react-dom/client"
 import {Sidebar} from "./navigation/Sidebar"
 import {Workspace} from "./Workspace"
 import "./theme.css"
 function App(){
 const [active,go]=React.useState("Обзор")
 return <main className="studio"><Sidebar active={active} go={go}/><Workspace active={active}/></main>
 }
 createRoot(document.getElementById("root")!).render(<App/>)`,
  );
  write(
    "src/navigation/Navigation.tsx",
    `import React from "react"
 export function Navigation({items,active,go}){
 return <nav className="navigation">{items.map((item,i)=><button className="menuItem" key={item} onClick={()=>go(item)} aria-current={active===item}><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx={i+2}/><path d="M4 10H20"/></svg>{item}</button>)}</nav>
 }`,
  );
  write(
    "src/Workspace.tsx",
    `import React from "react"
 export function Workspace({active}){
 return <section className="workspace">
 <header><span>Orbit　 /　 Студия</span><button className="action">+　Проект</button></header>
 <h1>{active}</h1>
 <div className="projects">{["Север","Атлас","Линия"].map((item,i)=><Card key={item} title={item} number={i}/>)}</div>
 <h2>Последние задачи</h2>
 {["Подготовить макеты для презентации","Обновить типографику","Собрать прототип навигации"].map((title,i)=><div className="task" key={title}><span>{title}</span><b>{["Сегодня","Завтра","Пятница"][i]}</b></div>)}
 </section>
 }
 function Card({title,number}){
 return <article className="projectCard"><div className={"art art"+number}><i/></div><h2>{title}</h2><p>{["Веб-дизайн","Айдентика","Приложение"][number]}</p></article>
 }
 export function Toolbar(){return <button className="action">Добавить</button>}`,
  );
  write(
    "src/theme.css",
    `*{box-sizing:border-box}body{font:18px Arial;color:#1b2140;background:#f4f4fa}main{display:flex;padding:22px;gap:40px;height:100vh}
 button{cursor:pointer;border:none;background:none;color:inherit;font:inherit;text-align:left;border-radius:12px;padding:14px 20px;display:flex;align-items:center;gap:16px}
 .navigation{display:grid;gap:6px;margin:42px 0 auto}svg{width:22px;stroke:currentColor;fill:none;stroke-width:1.6}button[aria-current=true],.action{color:white;background:#7157dd}
 .workspace{flex:1;padding-right:24px}header,.task{display:flex;justify-content:space-between;align-items:center}header{color:#77768a;height:66px}h1{font-size:42px;letter-spacing:-1.6px;margin:22px 0}h2{font-size:23px;margin:26px 0 14px}
 .projects{display:flex;gap:20px}.projectCard{flex:1;background:white;border-radius:20px;padding:12px;box-shadow:0 6px 20px #39335d0a}.art{height:142px;border-radius:12px;background:linear-gradient(125deg,#2c3061,#bb9bff);position:relative;overflow:hidden}.art i{position:absolute;background:#fff7;border-radius:50%;width:180px;height:180px;right:15%;bottom:-60%;box-shadow:0 0 0 23px #fff3,0 0 0 46px #fff2}.art1{background:linear-gradient(135deg,#fc8f74,#f9c990)}.art1 i{border-radius:24px;transform:rotate(45deg)}.art2{background:linear-gradient(135deg,#267889,#9be4ce)}.art2 i{bottom:38%}.projectCard h2{margin:12px 8px 4px}.projectCard p{margin:4px 8px 10px;color:#717086;font-size:16px}.task{border-top:1px solid #dcdce7;padding:15px 0}.task span:before{content:"";border:2px solid #afafbf;display:inline-block;width:14px;height:14px;border-radius:5px;margin-right:14px}.task b{font-size:15px;color:#676880;font-weight:400}`,
  );
  let pages = new Map();
  const server = http.createServer((req, res) => {
    const file = pages.get(req.url === "/" ? "index.html" : req.url.slice(1));
    if (!file) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      "Content-Type",
      req.url.endsWith(".js")
        ? "text/javascript"
        : req.url.endsWith(".css")
          ? "text/css"
          : "text/html; charset=utf-8",
    );
    res.end(file);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  async function version(n) {
    if (n >= 3)
      write(
        "src/Account.tsx",
        `import React from "react"
 export function Account(){
 const [unread,read]=React.useState(4)
 return <button className="account" onClick={()=>read(0)}>Анна · {unread}</button>
 }`,
      );
    write(
      sidebar,
      `import React from "react"
 import { Navigation } from "./Navigation"
 import styles from "./Sidebar.module.css"
 ${n >= 3 ? 'import { Account } from "../Account"' : ""}
 export function Sidebar({active,go}){
 const items=["Обзор","Проекты","Задачи","Команда",${n >= 3 ? '"Входящие","Настройки"' : ""}]
 return <aside className={styles.rail}>
 <strong>◒　Orbit</strong>
 <Navigation items={items} active={active} go={go}/>
 ${n >= 3 ? "<Account/>" : '<button className="account">Анна · Студия</button>'}
 </aside>
 }`,
    );
    write(
      "src/navigation/Sidebar.module.css",
      `.rail {width:${n === 1 ? 288 : 232}px;display:flex;flex-direction:column;border-radius:22px;padding:${n === 1 ? 24 : 16}px;background:${n === 1 ? "#20213f;color:#f8f7ff" : "#fff;color:#252540"}}.rail strong{font-size:30px;padding:12px 16px}.rail button{font-size:${n === 1 ? 20 : 17}px}.rail>button{border-top:1px solid #8886;border-radius:0}`,
    );
    write("src/version.ts", "export const version=" + n);
    await render();
  }
  async function render() {
    const result = await build({
      root: dir,
      configFile: false,
      publicDir: false,
      logLevel: "error",
      build: { write: false, minify: false },
    });
    pages = new Map(result.output.map((f) => [f.fileName, f.source || f.code]));
  }
  const engine = new Engine(path.join(profile, "vault"));
  const id = engine.run({ op: "add", path: dir });
  engine.run({ op: "active", id });
  engine.run({
    op: "settings",
    value: { ...engine.settings(), theme: "light", delay: 120 },
  });
  engine.db.close();
  return {
    root,
    profile,
    id,
    version,
    render,
    origin: "http://127.0.0.1:" + server.address().port,
    close: () => server.close(),
  };
}
