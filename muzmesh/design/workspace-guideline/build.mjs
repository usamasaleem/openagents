// Builds index.html from the app's own bot colours and icons. Run: node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const fe = '../../../workspace/frontend/';
const req = createRequire(here(fe + 'package.json'));
const React = req('react');
const { renderToStaticMarkup } = req('react-dom/server');
const lucide = req('lucide-react');
const svg = (name, size = 16) => renderToStaticMarkup(React.createElement(lucide[name], { size, 'aria-hidden': true }));

const src = readFileSync(here(fe + 'muzmesh/bots/bot-icon.tsx'), 'utf8');
const jobs = [...src.matchAll(/^\s+(\w+): \['(#\w+)', '(#\w+)', '(#\w+)'\],/gm)].map(([, k, hi, c, lo]) => ({ k, hi, c, lo }));
const icons = Object.fromEntries([...src.match(/ICON_COMPONENTS[^{]*\{([^}]*)\}/)[1].matchAll(/(\w+): (\w+)/g)].map(([, k, v]) => [k, v]));
if (jobs.length !== 11) throw new Error('expected 11 job colours, got ' + jobs.length);
const job = Object.fromEntries(jobs.map((j) => [j.k, j]));
const bot = (k, size = 46, state = '', badge = false) => {
  const j = job[k];
  return `<span class="stone ${state}" style="width:${size}px;height:${size}px;font-size:${size / 4}px;--hi:${j.hi};--c:${j.c};--lo:${j.lo}" aria-hidden="true"><i class="body"></i><i class="eyes"><i class="eye"></i><i class="eye"></i></i>${badge ? `<i class="badge">${svg(icons[k], Math.round(size * 0.25))}</i>` : ''}</span>`;
};

const colours = [
  ['Page', '--bg', '#000000', 'Behind every screen'],
  ['Panel', '--panel', '#09090B', 'Cards, search, panels'],
  ['Panel raised', '--panel-2', '#121214', 'Selected tabs, pills, nested cards'],
  ['Text', '--text', '#F5F5F7', 'Headlines, names, primary button fill'],
  ['Muted', '--muted', '#A1A1A6', 'Descriptions and meta'],
  ['Faint', '--faint', '#6E6E73', 'Large second lines only'],
  ['Live', '--green', '#4FD073', 'A bot that is online'],
];
const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return ((x + 0.05) / (y + 0.05)).toFixed(1); };

const glows = [
  ['Indigo', '#9C8CFF', '#1A1F86', 'Focus and live tests'],
  ['Magenta', '#FF6DB6', '#571A6E', 'Latest result'],
  ['Ember', '#FF5A36', '#6E1206', 'Needs attention'],
  ['Graphite', '#5C5C66', '#17171B', 'Quiet and offline'],
];
const rimCss = 'background:#000; border-radius:40px; box-shadow: inset 0 16px 30px -10px var(--edge), inset 0 0 44px 6px var(--mid), inset 0 0 6px 0 var(--edge);';
const riseCss = 'background:radial-gradient(120% 75% at 50% 115%, #A9A2F0 0%, #6660C9 34%, #1B1A44 66%, #000 100%);';
const rimOf = (edge, mid) => `--edge:${edge};--mid:${mid}`;
const jobRim = (k) => rimOf(job[k].c, `color-mix(in srgb, ${job[k].c} 38%, #000)`);
const DIGITS = ['01110 10001 10001 10001 10001 10001 01110','00100 01100 00100 00100 00100 00100 01110','01110 10001 00001 00010 00100 01000 11111','11110 00001 00001 01110 00001 00001 11110','00010 00110 01010 10010 11111 00010 00010','11111 10000 11110 00001 00001 10001 01110','00110 01000 10000 11110 10001 10001 01110','11111 00001 00010 00100 01000 01000 01000','01110 10001 10001 01110 10001 10001 01110','01110 10001 10001 01111 00001 00010 01100'];
const dots = (n, h = 56) => { const chars = String(n).split(''); const c = chars.map((d, i) => DIGITS[+d].split(' ').map((row, y) => [...row].map((b, x) => (b === '1' ? `<circle cx="${i * 6 + x + 0.5}" cy="${y + 0.5}" r=".38"/>` : '')).join('')).join('')).join(''); const w = chars.length * 6 - 1; return `<svg class="dots" height="${h}" width="${(h * w) / 7}" viewBox="0 0 ${w} 7" role="img" aria-label="${n}">${c}</svg>`; };
const tokens = `:root{\n${colours.map(([, v, h]) => `  ${v}: ${h};`).join('\n')}\n  --line: rgba(255,255,255,.07);\n  --r-pill: 999px; --r-card: 24px; --r-panel: 28px; --r-row: 16px;\n  --r-glow: 40px; --rise: radial-gradient(120% 75% at 50% 115%, #A9A2F0 0%, #6660C9 34%, #1B1A44 66%, #000 100%);\n${glows.map(([n, e, m]) => `  --glow-${n.toLowerCase()}-edge: ${e}; --glow-${n.toLowerCase()}-mid: ${m};`).join('\n')}\n  --gap: 12px; --font: "Figtree", system-ui, sans-serif;\n}\n`;
writeFileSync(here('tokens.css'), tokens);

const chapters = [
  ['intro', 'Introduction', ['The idea', 'Three rules']],
  ['colour', 'Colour', ['Surfaces and text', 'Job colours']],
  ['grad', 'Gradients', ['Rim glows', 'Job glows', 'Rise', 'Dots']],
  ['type', 'Typography', ['Scale', 'Two-tone headlines']],
  ['shape', 'Shape and space', ['Radius', 'Spacing']],
  ['bots', 'Bots', ['Jobs', 'States']],
  ['components', 'Components', ['Actions', 'Bot card', 'Decision row']],
  ['voice', 'Voice', ['Lines from the app']],
  ['apps', 'Applications', ['Screens', 'Phone']],
  ['downloads', 'Downloads', ['Files']],
];
const thumbs = ['planner', 'designer', 'scout', 'writer', 'reviewer', 'assistant', 'builder', 'marketer', 'sales', 'support'];
const copy = (text, label = text) => `<button class="copy" data-copy="${text.replace(/"/g, '&quot;')}">${label}</button>`;
const head = (id, n, title, line, k) => `<header class="hero" style="--tint:${job[k].c}"><div><h2>${title}</h2><p>${line}</p></div>${bot(k, 120)}</header>`;
const win = (file, alt, label) => `<figure class="win"><img src="img/${file}.jpg" alt="${alt}" loading="lazy"><figcaption>${label}</figcaption></figure>`;
const h3 = (id, i, title) => `<h3 id="${id}-${i}">${title}</h3>`;

const nav = chapters.map(([id, name, subs], i) => `<li data-ch="${id}" data-words="${[name, ...subs].join(' ').toLowerCase()} "><a href="#${id}">${bot(thumbs[i], 20)}<span>${name}</span></a><ul>${subs.map((s, k) => `<li><a href="#${id}-${k}">${s}</a></li>`).join('')}</ul></li>`).join('');

const html = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Workspace design guidelines (draft)</title>
<link rel="stylesheet" href="figtree.css"><link rel="stylesheet" href="tokens.css">
<style>
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 var(--font);-webkit-font-smoothing:antialiased}
[data-theme=light]{--bg:#F5F5F7;--panel:#FFFFFF;--panel-2:#EDEDF0;--text:#1D1D1F;--muted:#55555A;--faint:#77777C;--line:rgba(0,0,0,.09)}
a{color:inherit;text-decoration:none}button,input{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}
:focus-visible{outline:2px solid var(--text);outline-offset:2px}
aside{position:fixed;inset:12px auto 12px 12px;width:248px;display:flex;flex-direction:column;gap:12px;padding:14px;background:var(--panel);border:1px solid var(--line);border-radius:var(--r-panel);overflow:auto;transition:transform .3s,visibility .3s}
.brand{display:flex;align-items:center;gap:10px;font-weight:600}.brand small{display:block;font-weight:400;font-size:13px;color:var(--muted)}
.icon{margin-left:auto;display:grid;place-items:center;width:32px;height:32px;border-radius:var(--r-pill)}.icon:hover{background:var(--panel-2)}
input[type=search]{width:100%;height:38px;padding:0 14px;border-radius:var(--r-pill);border:1px solid var(--line);background:var(--bg)}
aside ul{list-style:none;margin:0;padding:0}aside li a{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:12px;color:var(--muted)}
aside li a:hover{color:var(--text)}aside li.on>a{background:var(--panel-2);color:var(--text)}
aside li ul{display:none;margin:2px 0 6px 40px}aside li.on ul,aside.searching li ul{display:block}aside li ul a{padding:3px 0;font-size:14px}
.seg{margin-top:auto;display:flex;padding:4px;gap:2px;border:1px solid var(--line);border-radius:var(--r-pill)}
.seg button{white-space:nowrap;flex:auto;padding:6px 10px;border-radius:var(--r-pill);font-size:13px;color:var(--muted)}.seg button[aria-pressed=true]{background:var(--panel-2);color:var(--text)}
#open{position:fixed;left:16px;top:16px;z-index:3;display:none;align-items:center;gap:8px;padding:9px 16px;border-radius:var(--r-pill);background:var(--panel-2);border:1px solid var(--line)}
main{margin-left:272px;padding:12px 24px 80px 12px;transition:margin .3s}
.shut aside{transform:translateX(-110%);visibility:hidden}.shut main{margin-left:0;padding-left:24px}.shut #open{display:flex}
section{max-width:1080px;margin:0 auto;padding-top:64px;scroll-margin-top:12px}h3{scroll-margin-top:24px;font-size:24px;letter-spacing:-.02em;margin:48px 0 16px}
.cover{position:relative;overflow:hidden;min-height:calc(100vh - 24px);max-width:none;padding:40px;border-radius:var(--r-panel);border:1px solid var(--line);display:flex;flex-direction:column;justify-content:flex-end;
background:radial-gradient(ellipse 55% 45% at 12% 0%,${job.scout.c}33,transparent),radial-gradient(ellipse 45% 40% at 88% 10%,${job.builder.c}2b,transparent),radial-gradient(ellipse 50% 40% at 60% 105%,${job.sales.c}26,transparent),var(--panel)}
.cover::after{content:"";position:absolute;width:460px;height:460px;border-radius:50%;left:var(--x,70%);top:var(--y,30%);translate:-50% -50%;background:radial-gradient(closest-side,${job.designer.c}30,transparent);pointer-events:none}
.crew{position:absolute;right:48px;top:48px;display:flex;gap:14px}
h1{font-size:clamp(52px,9vw,128px);line-height:.96;letter-spacing:-.045em;font-weight:600;margin:0;animation:focus 1.1s cubic-bezier(.2,.7,.2,1) both}h1 span,h2 span{display:block;color:var(--muted)}
@keyframes focus{from{opacity:0;filter:blur(18px);transform:translateY(14px)}}
.sum{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:24px;margin-top:28px}.sum p{max-width:40ch;margin:0;color:var(--muted);font-size:17px}
.sum dl{display:flex;gap:32px;margin:0}.sum dd{margin:0;font-size:34px;font-weight:600}.sum dt{font-size:13px;color:var(--muted)}
.hero{display:flex;justify-content:space-between;align-items:center;gap:24px;padding:40px;border-radius:var(--r-panel);border:1px solid var(--line);background:radial-gradient(ellipse 70% 120% at 10% 0%,color-mix(in srgb,var(--tint) 32%,transparent),transparent),var(--panel)}
h2{font-size:clamp(34px,5vw,64px);line-height:1.02;letter-spacing:-.035em;font-weight:600;margin:0}.hero p{margin:12px 0 0;color:var(--muted);font-size:17px}
.grid{display:grid;gap:var(--gap);grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-card);padding:18px}
.sw{padding:0;overflow:hidden}.sw>i{display:block;height:96px;border-bottom:1px solid var(--line)}.sw>div{padding:14px 18px}
.muted{color:var(--muted)}small,.small{font-size:13px}
.copy{display:inline-block;padding:2px 10px;margin:4px 4px 0 0;border-radius:var(--r-pill);background:var(--panel-2);font-size:13px;font-variant-numeric:tabular-nums}
.note{border-left:0;background:var(--panel-2);border-radius:var(--r-row);padding:14px 18px;margin-top:16px}
.spec{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding:18px 0;border-top:1px solid var(--line)}.spec span:first-child{min-width:0}
.box{height:120px;background:var(--panel-2);border:1px solid var(--line);margin-bottom:12px}
.bar{height:14px;background:var(--text);border-radius:4px;margin-bottom:8px}
.stone{position:relative;display:inline-block;flex:none}.stone i{display:block;font-style:normal}
.body{position:absolute;inset:0;border-radius:48% 48% 44% 44%/54% 54% 42% 42%;background:radial-gradient(circle at 32% 22%,rgba(255,255,255,.9) 0 7%,rgba(255,255,255,0) 18%),radial-gradient(circle at 50% 35%,var(--hi) 0%,var(--c) 55%,var(--lo) 100%);box-shadow:inset 0 -.12em .25em rgba(0,0,0,.28),inset 0 .08em .12em rgba(255,255,255,.35),0 .35em .7em -.25em var(--c)}
.stone .eyes{position:absolute;left:0;right:0;top:36%;display:flex;justify-content:center;gap:18%}.stone .eye{width:12%;height:.55em;min-height:3px;border-radius:999px;background:rgba(10,12,20,.82);animation:blink 5.5s infinite}
.stone .badge{position:absolute;right:-6%;bottom:-6%;width:42%;height:42%;border-radius:999px;background:#1c1c1f;box-shadow:0 0 0 2px #0b0b0c;display:grid;place-items:center;color:#e8e8ea}
.working .body{animation:breathe 2.4s ease-in-out infinite}.needs .body,.needs .eyes{animation:hop 1.8s cubic-bezier(.3,.7,.4,1) infinite}
.offline .body{filter:saturate(.35) brightness(.7)}.stone.offline .eye{height:2px;min-height:2px;animation:none}
@keyframes breathe{50%{transform:scale(1.05,.96) translateY(3%)}}@keyframes hop{0%,55%,100%{transform:translateY(0)}70%{transform:translateY(-14%)}85%{transform:scale(1.06,.94)}}@keyframes blink{0%,94%,100%{transform:scaleY(1)}96%{transform:scaleY(.15)}}
.cta{background:var(--text);color:var(--bg);font-weight:600;border-radius:var(--r-pill);padding:12px 22px}.pill{background:var(--panel-2);border-radius:var(--r-pill);padding:8px 14px;font-size:14px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--gap)}
.person{background:radial-gradient(ellipse 200px 125px at 20% 0%,color-mix(in srgb,var(--tint) 24%,transparent),transparent),var(--panel)}.person .top{display:flex;justify-content:space-between;align-items:center}.person strong{display:block;margin-top:14px;font-size:16px}
.decide{display:flex;flex-wrap:wrap;align-items:center;gap:14px}.decide>span:nth-child(2){flex:1;min-width:200px}
.win{margin:0 0 var(--gap)}.win img{display:block;width:100%;border-radius:var(--r-row);border:1px solid var(--line)}figcaption{font-size:13px;color:var(--muted);padding:8px 4px}
.scroller{height:min(560px,70vh);overflow:auto;border:1px solid var(--line);border-radius:var(--r-card);padding:12px 12px 0;background:var(--panel)}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--gap)}.phone{max-width:300px}
#toast{position:fixed;left:50%;bottom:24px;translate:-50% 0;padding:10px 18px;border-radius:var(--r-pill);background:var(--text);color:var(--bg);font-weight:600;opacity:0;pointer-events:none;transition:opacity .2s}#toast.on{opacity:1}
@media(max-width:800px){main{margin-left:0;padding:12px}.shut main{padding-left:12px}aside{z-index:4;width:min(300px,calc(100vw - 24px))}.cover{padding:24px}.crew{right:auto;left:24px;top:80px}.crew .stone:nth-child(n+5){display:none}.hero{padding:24px}.hero>.stone{display:none}.two{grid-template-columns:1fr}.sum dl{gap:20px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}

.cover{background:radial-gradient(90% 60% at 50% 118%,#8D86E0 0%,#4A44A6 30%,#141334 60%,transparent 100%),radial-gradient(rgba(255,255,255,.13) 1px,transparent 1.5px) 0 0/16px 16px,#000}
.dotted{background-image:radial-gradient(rgba(255,255,255,.12) 1px,transparent 1.5px);background-size:14px 14px}
.rim,.rise,.today{--text:#F5F5F7;--muted:#B9B9C2;--panel-2:rgba(255,255,255,.12);--bg:#000;color:var(--text)}
.rim{background-color:#000;border-radius:40px;padding:26px;display:flex;flex-direction:column;align-items:flex-start;gap:8px;box-shadow:inset 0 16px 30px -10px var(--edge),inset 0 0 44px 6px var(--mid),inset 0 0 6px 0 var(--edge)}
.lit .rim{min-height:240px}.lit .rim .copy{margin-top:auto}.small-rim{border-radius:32px;padding:22px}
.person.rim{display:block;background:#000}
.hero{background:#000;box-shadow:inset 0 18px 36px -12px color-mix(in srgb,var(--tint) 80%,transparent),inset 0 0 60px 8px color-mix(in srgb,var(--tint) 30%,#000);border:0;border-radius:40px;--text:#F5F5F7;--muted:#B9B9C2;color:var(--text)}
.rise{background:radial-gradient(120% 75% at 50% 115%,#A9A2F0 0%,#6660C9 34%,#1B1A44 66%,#000 100%);border-radius:40px;min-height:340px;padding:40px 24px 130px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px}
.rise p{font-size:22px;font-weight:600;margin:0}.rise.short{min-height:200px;padding:32px 24px 80px}
.dots{fill:currentColor;max-width:100%}.dotrow{display:flex;flex-wrap:wrap;gap:24px;align-items:center}
.today{background-color:#000;border:1px solid var(--line);border-radius:40px;padding:12px;display:grid;gap:12px}.trio{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.stat{align-items:center;gap:18px;min-height:220px}.today .cta{color:#000}
@media(max-width:800px){.trio{grid-template-columns:1fr}}
.cover .sum p,.cover dt{color:#EDEDF2}[data-theme=light] .cover{--text:#F5F5F7;--muted:#B9B9C2;color:var(--text)}.scroller{color-scheme:dark}
</style></head><body>
<button id="open">${svg('Menu')} Contents</button>
<aside aria-label="Contents">
<div class="brand">${bot('assistant', 30)}<span>Workspace<small>Guidelines, draft</small></span><button class="icon" id="shut" aria-label="Hide contents">${svg('PanelLeft')}</button></div>
<input type="search" id="q" placeholder="Search" aria-label="Search chapters"><ul id="nav">${nav}</ul><p id="none" class="small muted" hidden>No chapter matches.</p>
<div class="seg" role="group" aria-label="Theme"><button data-t="dark" aria-pressed="true">Dark</button><button data-t="light" aria-pressed="false">Light, proposed</button></div>
</aside>
<main>
<section id="intro" class="cover"><div class="crew">${['designer', 'sales', 'writer', 'builder', 'scout', 'marketer'].map((k) => bot(k, 56)).join('')}</div>
<h1>Design<span>guidelines</span></h1><div class="sum"><p>How the workspace looks and speaks: people are the bosses, bots do the work.</p>
<dl><div><dd>10</dd><dt>chapters</dt></div><div><dd>11</dd><dt>job glows</dt></div><div><dd>1</dd><dt>typeface</dt></div></dl></div></section>
<section>${h3('intro', 0, 'The idea')}<p>A calm, near-black room where the colour comes from your team. If something glows, a bot or a job owns it.</p>${h3('intro', 1, 'Three rules')}<div class="grid">
<div class="card"><strong>One white button.</strong><p class="muted">Each view has one main action.</p></div><div class="card"><strong>Colour means who.</strong><p class="muted">Job colours mark bots and their cards.</p></div><div class="card"><strong>Say the next step.</strong><p class="muted">“Needs you”, “Yes, do it”, “Not now”.</p></div></div></section>

<section id="colour">${head('colour', 1, 'Colour', 'Quiet surfaces. Select a value to copy it.', 'designer')}${h3('colour', 0, 'Surfaces and text')}<div class="grid">
${colours.map(([n, v, hex, use]) => `<div class="card sw"><i style="background:${hex}"></i><div><strong>${n}</strong><div class="small muted">${use}</div>${copy(hex)}${copy(`var(${v})`, v)}</div></div>`).join('')}</div>
<p class="note">Faint on the page is ${ratio('#6E6E73', '#000000')}:1, and ${ratio('#6E6E73', '#09090B')}:1 on a panel. That is below the 4.5:1 needed for small text, yet the app uses it for small meta today. Use Muted (${ratio('#A1A1A6', '#000000')}:1) for anything small.</p>
${h3('colour', 1, 'Job colours')}<div class="grid">${jobs.map((j) => `<div class="card row">${bot(j.k, 44)}<div><strong style="text-transform:capitalize">${j.k}</strong><br>${copy(j.c)}</div></div>`).join('')}</div></section>

<section id="grad">${head('grad', 2, 'Gradients', 'Black in the middle, light at the edge.', 'scout')}${h3('grad', 0, 'Rim glows')}<div class="grid lit">
${glows.map(([n, e, m, use]) => `<div class="rim dotted" style="${rimOf(e, m)}"><strong>${n}</strong><span class="small muted">${use}</span>${copy(`--edge:${e}; --mid:${m}; ${rimCss}`, 'Copy CSS')}</div>`).join('')}</div>
${h3('grad', 1, 'Job glows')}<p class="muted">The same recipe, lit by each job's own colour.</p><div class="grid">${jobs.map((j) => `<div class="rim small-rim" style="${jobRim(j.k)}">${bot(j.k, 44)}<strong style="text-transform:capitalize">${j.k}</strong>${copy(`--edge:${j.c}; --mid:color-mix(in srgb, ${j.c} 38%, #000); ${rimCss}`, 'Copy CSS')}</div>`).join('')}</div>
${h3('grad', 2, 'Rise')}<div class="rise">${dots(4, 70)}<p>things need you today.<br>Two of them are late.</p></div><p class="small muted">Example text. One per screen, for the summary. Keep words above the brightest part. ${copy(riseCss, 'Copy CSS')}</p>
${h3('grad', 3, 'Dots')}<div class="card dotted dotrow">${dots('0123456789', 40)}<p class="muted">A faint grid on black, and dot digits for one big number per card. Words stay in Figtree.</p></div></section>

<section id="type">${head('type', 3, 'Typography', 'Figtree for everything.', 'writer')}${h3('type', 0, 'Scale')}
${[['Headline', 46, 560, '-.035em', 'Start a conversation.'], ['Section', 24, 600, '-.02em', 'Sales'], ['Card title', 16, 600, '0', 'brand-designer'], ['Body', 15, 400, '0', 'Give each one a person to answer to.'], ['Meta', 13, 400, '0', 'Late · Owed to Halden']].map(([n, s, w, ls, t]) => `<div class="spec"><span style="font-size:${s}px;font-weight:${w};letter-spacing:${ls};line-height:1.15">${t}</span><span class="small muted">${n}<br>${copy(`font: ${w} ${s}px/1.15 var(--font); letter-spacing: ${ls};`, `${s}px / ${w}`)}</span></div>`).join('')}
${h3('type', 1, 'Two-tone headlines')}<div class="card"><h2>Your team.<span>You are the bosses.</span></h2></div><p class="note">First line in Text, second in grey. The app currently uses Muted on Chats and Faint on Departments. Proposal: Muted everywhere.</p></section>

<section id="shape">${head('shape', 4, 'Shape and space', 'Round, soft and evenly spaced.', 'reviewer')}${h3('shape', 0, 'Radius')}<div class="grid">${[['Pill', '999px', 'Buttons, search, tabs'], ['Panel', '28px', 'Large containers'], ['Card', '24px', 'Bot and summary cards'], ['Row', '16px', 'List rows']].map(([n, r, u]) => `<div class="card"><div class="box" style="border-radius:${r}"></div><strong>${n}</strong> ${copy(r)}<div class="small muted">${u}</div></div>`).join('')}</div>
${h3('shape', 1, 'Spacing')}<div class="card">${[4, 8, 12, 18, 24, 28].map((n) => `<div class="row"><span class="bar" style="width:${n * 6}px"></span>${copy(n + 'px')}</div>`).join('')}<p class="muted small">12px between cards. 18px inside a card, 28px inside a panel.</p></div></section>

<section id="bots">${head('bots', 5, 'Bots', 'A face for every job.', 'assistant')}${h3('bots', 0, 'Jobs')}<div class="grid">${jobs.map((j) => `<div class="card row">${bot(j.k, 56, '', true)}<strong style="text-transform:capitalize">${j.k}</strong></div>`).join('')}</div>
${h3('bots', 1, 'States')}<div class="grid">${[['', 'Ready', 'Eyes open.'], ['working', 'Working', 'Breathes.'], ['needs', 'Needs yes', 'Hops.'], ['offline', 'Offline', 'Eyes closed, colour drained.']].map(([c, n, d]) => `<div class="card">${bot('sales', 64, c)}<p><strong>${n}</strong><br><span class="muted">${d}</span></p></div>`).join('')}</div></section>

<section id="components">${head('components', 6, 'Components', 'Live pieces, built from the app’s values.', 'builder')}${h3('components', 0, 'Actions')}<div class="card row"><button class="cta">New group thread</button><button class="pill">Not now</button><input type="search" placeholder="Search by name, role or department" aria-label="Example search" style="flex:1;min-width:200px"></div>
${h3('components', 1, 'Bot card')}<div class="grid">${[['designer', 'brand-designer', 'Design'], ['sales', 'sales-outbound', 'Sales'], ['builder', 'site-builder', 'Development']].map(([k, n, d]) => `<div class="rim person" style="${jobRim(k)}"><div class="top">${bot(k, 46, 'offline', true)}<span class="small muted">Offline</span></div><strong>${n}</strong><span class="small muted">${d}</span></div>`).join('')}</div>
${h3('components', 2, 'Decision row')}<div class="card decide">${bot('scout', 34)}<span><strong>Follow up with prospects who opened but did not reply</strong><br><span class="small muted">Example idea from lead-scout</span></span><button class="cta">Yes, do it</button><button class="pill">Not now</button></div></section>

<section id="voice">${head('voice', 7, 'Voice', 'Short, plain, addressed to the boss.', 'marketer')}${h3('voice', 0, 'Lines from the app')}<div class="grid">${[['Start a conversation.', 'Who can help?'], ['Your team.', 'You are the bosses. Bots do the work.'], ['What we owe.', 'And what is at risk.']].map(([a, b]) => `<div class="card"><strong>${a}</strong><br><span class="muted">${b}</span></div>`).join('')}</div>
<p class="note">Write “Needs you”, not “Pending approvals”. Write “Make a promise”, not “Create commitment”.</p></section>

<section id="apps">${head('apps', 8, 'Applications', 'The rules on real screens, from a local test workspace.', 'sales')}${h3('apps', 0, 'Screens')}<p class="muted small">Proposed: Today in full black with glows. Sample figures.</p><div class="today dotted"><div class="trio">${[['Inbox', 'unread', 12, 'indigo'], ['Waiting on you', 'to approve', 2, 'ember'], ['Working', 'bots on it', 6, 'magenta']].map(([t, u, n, g]) => { const [, e, m] = glows.find((x) => x[0].toLowerCase() === g); return `<div class="rim stat" style="${rimOf(e, m)}"><strong>${t}</strong>${dots(n)}<span class="small muted">${u}</span></div>`; }).join('')}</div><div class="rise short"><p>Two page drafts are waiting for your yes.</p><button class="cta">Review them</button></div></div><p class="muted small" style="margin-top:32px">The app as it looks today. It does not use the new black or glows yet.</p><p class="muted small">Scroll inside the frame. Names and figures are sample data.</p>
<div class="scroller" tabindex="0" aria-label="Screens, scrollable">${win('start', 'Start a conversation screen with six bot cards', 'Start a conversation')}${win('departments', 'Departments screen with a needs-you list', 'Departments')}${win('today', 'Today screen with summary cards', 'Today')}${win('owe', 'What we owe screen with promise cards', 'What we owe')}${win('projects', 'Projects list', 'Projects')}${win('tasks', 'Task list', 'Tasks')}</div>
${h3('apps', 1, 'Phone')}<div class="two"><div class="phone">${win('phone', 'Chats on a phone', 'Chats at 390px')}</div><p class="note" style="align-self:start">Not yet in this direction: the phone chat list and the Tasks list still use the older compact style, with smaller radii and a different avatar.</p></div></section>

<section id="downloads">${head('downloads', 9, 'Downloads', 'Take the values with you.', 'support')}${h3('downloads', 0, 'Files')}<div class="row"><a class="cta" href="tokens.css" download>tokens.css</a><a class="pill" href="figtree.css" download>Figtree font</a><a class="pill" href="OFL.txt" download>Font licence</a><a class="pill" href="prompt.md" download>The prompt</a></div></section>
</main><div id="toast" role="status"></div>
<script>
const $=(s)=>document.querySelector(s),$$=(s)=>[...document.querySelectorAll(s)];
const shut=(v)=>{document.body.classList.toggle('shut',v);(v?$('#open'):$('#shut')).focus({preventScroll:true})};
$('#shut').onclick=()=>shut(true);$('#open').onclick=()=>shut(false);
const small=matchMedia('(max-width:800px)');if(small.matches)document.body.classList.add('shut');
$$('#nav a').forEach(a=>a.addEventListener('click',()=>{if(small.matches)shut(true)}));
addEventListener('keydown',e=>{if(e.key==='Escape'&&small.matches)shut(true)});
$('#q').oninput=(e)=>{const q=e.target.value.trim().toLowerCase();$('aside').classList.toggle('searching',!!q);let n=0;$$('#nav>li').forEach(li=>{li.hidden=!li.dataset.words.includes(q);n+=!li.hidden});$('#none').hidden=!!n};
$$('.seg button').forEach(b=>b.onclick=()=>{document.documentElement.dataset.theme=b.dataset.t;$$('.seg button').forEach(x=>x.setAttribute('aria-pressed',x===b))});
let timer;const say=(t)=>{$('#toast').textContent=t;$('#toast').classList.add('on');clearTimeout(timer);timer=setTimeout(()=>$('#toast').classList.remove('on'),1600)};
$$('.copy').forEach(b=>b.onclick=()=>navigator.clipboard.writeText(b.dataset.copy).then(()=>say('Copied '+b.dataset.copy),()=>say('Copy failed. Select the value by hand.')));
const spy=()=>{let cur='intro';$$('section[id]').forEach(s=>{if(s.getBoundingClientRect().top<innerHeight*.35)cur=s.id});$$('#nav>li').forEach(li=>li.classList.toggle('on',li.dataset.ch===cur))};
addEventListener('scroll',spy,{passive:true});spy();
$('.cover').addEventListener('pointermove',e=>{const r=e.currentTarget.getBoundingClientRect();e.currentTarget.style.setProperty('--x',e.clientX-r.left+'px');e.currentTarget.style.setProperty('--y',e.clientY-r.top+'px')});
</script></body></html>`;
writeFileSync(here('index.html'), html);
console.log('built', html.length);
