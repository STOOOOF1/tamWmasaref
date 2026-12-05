// يولّد صفحة تصفح المذكرات (sites/mudhakkirat/index.html) من مصادر HTML في files/src
// المصدر واحد: تعديل المذكرة أو الملخص أو المعايير يكون في files/src ثم يُعاد التوليد.
// التشغيل من جذر المستودع: node sites/mudhakkirat/build.js
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../../files/src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

// يقيّد قواعد CSS الخاصة بملف ما بصنف حاويته حتى لا تؤثر في غيره
function scopeCss(css, scope) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => {
    const s = sel.split(',').map((x) => {
      x = x.trim();
      if (!x) return '';
      if (/^(html|body)$/.test(x)) return scope;
      return scope + ' ' + x;
    }).filter(Boolean).join(',');
    return `${s}{${body}}`;
  });
}

function sections(html) {
  const out = [];
  const re = /<section([^>]*)>([\s\S]*?)<\/section>/g;
  let m;
  while ((m = re.exec(html))) out.push({ attrs: m[1], body: m[2] });
  return out;
}

function lessonsOf(text) {
  // «الدرس 3» أو «الدرسان 5 و6» ← [3] أو [5,6]
  const m = text.match(/الدرس(?:ان)?\s+([\d\sو]+)/);
  return m ? m[1].split(/\s*و\s*|\s+/).map(Number).filter(Boolean) : [];
}

const scripts = [];
function takeScripts(body, docKey, idx) {
  return body.replace(/<script>([\s\S]*?)<\/script>/g, (m, code) => {
    scripts.push(`${JSON.stringify(docKey + ':' + idx)}:function(){${code}}`);
    return '';
  });
}

// ===== المذكرة المدمجة =====
const memoHtml = read('memo.html');
const memo = sections(memoHtml).map((s, i) => {
  if (/class="cover"/.test(s.attrs)) return { title: 'المقدمة والفهرس', chip: 'الغلاف', lessons: [], html: `<section class="cover">${s.body}</section>` };
  const chip = strip((s.body.match(/<span class="chip">([\s\S]*?)<\/span>/) || [])[1] || '');
  const title = strip((s.body.match(/<h2>([\s\S]*?)<\/h2>/) || [])[1] || '');
  return { title, chip, lessons: lessonsOf(chip), html: `<section>${s.body}</section>` };
});

// ===== الملخص =====
const sumHtml = read('summary.html');
const sumCss = (sumHtml.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
const summary = sections(sumHtml).map((s, i) => {
  const body = takeScripts(s.body, 'summary', i);
  if (/class="scover"/.test(s.attrs)) return { title: 'الغلاف والخريطة الذهنية', chip: 'الغلاف', lessons: [], html: `<section class="scover">${body}</section>` };
  const chip = strip((body.match(/<span class="chip">([\s\S]*?)<\/span>/) || [])[1] || '');
  const title = strip((body.match(/<h2>([\s\S]*?)<\/h2>/) || [])[1] || '');
  return { title, chip, lessons: lessonsOf(chip), html: `<section>${body}</section>` };
});
// الصفحة الأولى من الملخص قد تحوي سكربت الخريطة خارج القسم مباشرة
const looseScript = sumHtml.replace(/<section[\s\S]*?<\/section>/g, '').match(/<script>([\s\S]*?)<\/script>/);
if (looseScript) scripts.push(`"summary:0":function(){${looseScript[1]}}`);

// ===== معايير أيوفي =====
const stdHtml = read('aaoifi.html');
const stdCss = (stdHtml.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
const standards = sections(stdHtml).map((s) => {
  const title = (s.attrs.match(/data-title="([^"]*)"/) || [])[1] || '';
  const les = (s.attrs.match(/data-lesson="([^"]*)"/) || [])[1];
  const chip = strip((s.body.match(/<span class="chip">([\s\S]*?)<\/span>/) || [])[1] || '');
  return { title, chip, lessons: les ? [Number(les)] : [], html: `<section>${s.body}</section>` };
});

const DOCS = {
  memo: { name: 'المذكرة المدمجة', icon: '📘', items: memo },
  summary: { name: 'الملخص', icon: '📝', items: summary },
  standards: { name: 'معايير أيوفي', icon: '⚖️', items: standards },
};

// القوالب: نص كل قسم في <template> حتى يُعرض قسم واحد في كل مرة
let templates = '';
const meta = {};
for (const [k, d] of Object.entries(DOCS)) {
  meta[k] = { name: d.name, icon: d.icon, items: d.items.map(({ title, chip, lessons }) => ({ title, chip, lessons })) };
  d.items.forEach((it, i) => { templates += `<template id="t-${k}-${i}">${it.html.trim()}</template>\n`; });
}

const docCss = [
  fs.readFileSync(path.join(SRC, 'print.css'), 'utf8').replace(/@page\{[^}]*\}/g, ''),
  scopeCss(sumCss, '.doc-summary'),
  scopeCss(stdCss, '.doc-standards'),
].join('\n');

const shell = fs.readFileSync(path.join(__dirname, 'shell.html'), 'utf8');
const out = shell
  .replace('/*DOC_CSS*/', () => docCss.replace(/url\(\.\.\/\.\.\/assets/g, 'url(../../assets'))
  .replace('/*DOCS_META*/', () => `const DOCS=${JSON.stringify(meta)};const DOC_SCRIPTS={${scripts.join(',')}};`)
  .replace('<!--TEMPLATES-->', () => templates);
fs.writeFileSync(path.join(__dirname, 'index.html'), out);
console.log('built sites/mudhakkirat/index.html:', Object.entries(DOCS).map(([k, d]) => `${k}=${d.items.length}`).join(' '));

// ===== المرجع المركز: يُضمَّن في ref-data.js ليُرفق بملف التصحيح =====
const refMd = fs.readFileSync(path.join(__dirname, '../../files/المرجع-المركز.md'), 'utf8');
fs.writeFileSync(path.join(__dirname, 'ref-data.js'), `/* مولَّد من files/المرجع-المركز.md بواسطة build.js؛ لا تعدّله يدويًا */\nconst REF_MD = ${JSON.stringify(refMd)};\n`);
console.log('built sites/mudhakkirat/ref-data.js:', refMd.length, 'chars');
