export function design(n) {
  const hue = 168 + n * 4;
  const cards = ["Motion systems", "Interface lab", "Brand identity"];
  return `<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1">
 <style>@font-face{font-family:Inter;src:url(/inter.woff2)}*{box-sizing:border-box}body{margin:0;background:#f8f8f4;font-family:Inter,sans-serif;color:#14272a}
 header,nav,article,footer{display:flex;align-items:center;justify-content:space-between}header{padding:24px 5%;font-weight:770;font-size:23px}
 nav{gap:3vw;font-weight:510;font-size:14px}a{color:inherit;text-decoration:none}
 main{margin:0 4%;padding:5%;background:hsl(${hue} 62% 89%);border-radius:24px;min-height:53vh;position:relative;overflow:hidden}
 h1{font-size:clamp(48px,6.6vw,140px);letter-spacing:-.08em;line-height:.98;margin:26px 0 42px;font-weight:650}label{letter-spacing:.13em;font-weight:650;font-size:12px}
 section{display:grid;grid-template-columns:repeat(${2 + (n % 2)},1fr);gap:22px;padding:0 4%}
 article{padding:22px 0;border-top:1px solid #ccc;font-weight:560}
 footer{margin:32px 4%;font-size:24px;letter-spacing:-.04em;font-weight:640}
 .orb{position:absolute;top:50%;right:${6 + (n % 5)}%;width:30vw;height:30vw;transform:translateY(-50%) rotate(${n * 9}deg);display:grid;place-items:center}
 i{position:absolute;width:50%;height:100%;border:2vw solid hsl(${hue} 60% 38%);border-radius:100%;box-shadow:inset 7px 10px 24px #ffffff90,0 6px 12px #11283314}
 button{background:#122829;border:none;color:white;padding:16px 27px;border-radius:32px;font:550 14px Inter}
 @media(max-width:650px){nav a:last-child{display:none}.orb{top:auto;bottom:2%;width:40vw;height:40vw;transform:none}main{min-height:58vh}section{display:block}}
 </style>
 <header><span>◉ &nbsp;orbit.</span><nav><a href="/">Studio</a><a href="/work">Work</a><a>Get in touch ↗</a></nav></header>
 <main><label>INDEPENDENT DESIGN STUDIO &nbsp; / &nbsp; ${n.toString().padStart(2, "0")}</label>
 <h1>${n % 3 === 0 ? "Build better.<br>Move faster." : n % 3 === 1 ? "Design in<br>motion." : "Shape what<br>comes next."}</h1>
 <button>Explore work &nbsp; ↗</button><div class="orb">${Array.from({ length: 6 + (n % 5) }, (_, k) => '<i style="transform:rotate(' + k * 21 + 'deg)"></i>').join("")}</div></main>
 <footer>Selected work <img src="/mark.svg" width="32"></footer>
 <section>${cards.map((v, k) => "<article>0" + (k + 1) + " &nbsp; " + v + "<span>↗</span></article>").join("")}</section>`;
}
