// يحوّل data/questions.md إلى data/questions.generated.ts
// يشتغل تلقائياً قبل كل build (prebuild). لو فيه خطأ في صيغة الملف
// البيلد بيقف برسالة عربية واضحة، والموقع يفضل على النسخة القديمة.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcPath = join(root, "data", "questions.md");
const outPath = join(root, "data", "questions.generated.ts");

const lines = readFileSync(srcPath, "utf8").split(/\r?\n/);

function fail(lineNo, msg) {
  console.error(`\n❌ خطأ في data/questions.md — سطر ${lineNo}: ${msg}\n`);
  process.exit(1);
}

// ---------- التصنيفات ----------
const categories = [];
const catIds = new Set();
let section = null;
let current = null;
const riddles = [];
const counters = {};

function finishQuestion() {
  if (!current) return;
  const { lineNo, category, hard, questionParts, options, correctCount, explanationParts } = current;
  const question = questionParts.join(" ").trim();
  const explanation = explanationParts.join(" ").trim();
  if (!question) fail(lineNo, "السؤال فاضي.");
  if (options.length !== 4)
    fail(lineNo, `السؤال «${question.slice(0, 40)}…» عنده ${options.length} اختيارات، والمطلوب 4 بالظبط.`);
  if (correctCount !== 1)
    fail(lineNo, `السؤال «${question.slice(0, 40)}…» لازم يكون عنده إجابة صحيحة واحدة بس معلّمة بـ * (لقيت ${correctCount}).`);
  if (!explanation) fail(lineNo, `السؤال «${question.slice(0, 40)}…» ناقصه الشرح (سطر يبدأ بـ >).`);
  counters[category] = (counters[category] ?? 0) + 1;
  const id = `${category}-${counters[category]}`;
  riddles.push({
    id,
    category,
    question,
    options,
    explanation,
    hard,
    _hash: hashText(id + question),
  });
  current = null;
}

function hashText(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// توزيع متوازن لمكان الإجابة الصحيحة: جوه كل تصنيف بنرتب الأسئلة
// بالهاش ونوزع الأماكن أ ب ج د بالتناوب، فالنتيجة متساوية تقريباً
// دايماً، والاختيارات الغلط بتتخلط بالهاش.
function balanceOptions() {
  const byCategory = new Map();
  for (const r of riddles) {
    if (!byCategory.has(r.category)) byCategory.set(r.category, []);
    byCategory.get(r.category).push(r);
  }
  for (const list of byCategory.values()) {
    const sorted = [...list].sort((a, b) => a._hash - b._hash);
    sorted.forEach((r, i) => {
      const target = i % 4;
      const correct = r.options.find((o) => o.correct);
      const wrong = r.options.filter((o) => !o.correct);
      const rand = seededRand(r._hash);
      for (let j = wrong.length - 1; j > 0; j--) {
        const k = Math.floor(rand() * (j + 1));
        [wrong[j], wrong[k]] = [wrong[k], wrong[j]];
      }
      const final = [];
      let w = 0;
      for (let p = 0; p < 4; p++) final.push(p === target ? correct.text : wrong[w++].text);
      r.options = final;
      r.correctIndex = target;
      delete r._hash;
    });
  }
}

lines.forEach((raw, idx) => {
  const lineNo = idx + 1;
  const line = raw.trim();
  if (line.startsWith("## ")) {
    finishQuestion();
    section = line.slice(3).trim();
    return;
  }
  if (section === "التصنيفات") {
    if (!line.startsWith("- ")) return;
    const parts = line.slice(2).split("|").map((p) => p.trim());
    if (parts.length !== 8)
      fail(lineNo, "سطر التصنيف لازم يكون 8 خانات مفصولة بـ | : المعرف | الإيموجي | الاسم | الاسم المختصر | الاسم بالإنجليزية | المختصر بالإنجليزية | الوصف | الوصف بالإنجليزية.");
    const [id, emoji, label, shortLabel, labelEn, shortLabelEn, description, descriptionEn] = parts;
    if (!/^[a-z][a-z0-9-]*$/.test(id)) fail(lineNo, `معرف التصنيف «${id}» لازم يكون حروف إنجليزية صغيرة وأرقام وشرطات.`);
    if (catIds.has(id)) fail(lineNo, `التصنيف «${id}» مكرر.`);
    catIds.add(id);
    categories.push({ id, emoji, label, shortLabel, labelEn, shortLabelEn, description, descriptionEn });
    return;
  }
  if (section === "الأسئلة") {
    if (line.startsWith("<!--")) return;
    const qm = line.match(/^###\s*\[([a-z][a-z0-9-]*)(!)?\]\s*(.*)$/);
    if (qm) {
      finishQuestion();
      const [, category, bang, rest] = qm;
      if (!catIds.has(category)) fail(lineNo, `التصنيف «${category}» مش موجود في قسم التصنيفات.`);
      current = {
        lineNo,
        category,
        hard: bang === "!",
        questionParts: rest ? [rest] : [],
        options: [],
        correctCount: 0,
        explanationParts: [],
      };
      return;
    }
    if (!current) return;
    if (line.startsWith("- ")) {
      let text = line.slice(2).trim();
      const correct = /\*\s*$/.test(text);
      if (correct) {
        text = text.replace(/\*\s*$/, "").trim();
        current.correctCount += 1;
      }
      if (!text) fail(lineNo, "اختيار فاضي.");
      current.options.push({ text, correct });
      return;
    }
    if (line.startsWith(">")) {
      current.explanationParts.push(line.slice(1).trim());
      return;
    }
    if (!line) return;
    if (current.options.length === 0) current.questionParts.push(line);
    else if (current.explanationParts.length > 0) current.explanationParts.push(line);
    else fail(lineNo, "سطر مش مفهوم جوه السؤال — الاختيارات تبدأ بـ - والشرح يبدأ بـ >.");
  }
});
finishQuestion();

if (categories.length === 0) fail(1, "مفيش تصنيفات — لازم قسم «## التصنيفات» قبل الأسئلة.");
if (riddles.length === 0) fail(1, "مفيش أسئلة — لازم قسم «## الأسئلة».");

balanceOptions();

// ---------- الإخراج ----------
const banner = `// ⚠️ ملف مولّد تلقائياً من data/questions.md — متعدلش هنا.
// عدّل data/questions.md وبعدين شغّل npm run build (أو اعمل commit والموقع هيتحدث لوحده).
`;
const out = `${banner}
export const CATEGORIES = ${JSON.stringify(categories, null, 2)} as const;

export const RIDDLES = ${JSON.stringify(riddles, null, 2)} as const;
`;
writeFileSync(outPath, out);

const dist = [0, 0, 0, 0];
riddles.forEach((r) => dist[r.correctIndex]++);
console.log(
  `✅ questions.md: ${riddles.length} سؤال في ${categories.length} تصنيفات (${categories
    .map((c) => `${c.id}: ${counters[c.id] ?? 0}`)
    .join("، ")}) — توزيع الإجابة الصحيحة أ/ب/ج/د: ${dist.join("/")}`
);
