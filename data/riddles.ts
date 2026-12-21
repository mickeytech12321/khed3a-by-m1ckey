import type { Lang } from "@/lib/i18n";
import { CATEGORIES, RIDDLES as GENERATED_RIDDLES } from "./questions.generated";

// بنك الأسئلة نفسه عايش في data/questions.md (ملف سهل التعديل)،
// وبيتحول تلقائياً إلى questions.generated.ts قبل كل build.
// الملف ده بيعرّف الأنواع والدوال المساعدة بس.

export type RiddleCategory = (typeof CATEGORIES)[number]["id"];

export interface Riddle {
  id: string;
  category: RiddleCategory;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  /** سؤال صعب/طويل — مش بيظهر في الجولات السريعة (10 ثواني) */
  hard: boolean;
}

export interface CategoryMeta {
  id: RiddleCategory;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
  emoji: string;
  description: string;
  descriptionEn: string;
}

export const CATEGORY_LIST: CategoryMeta[] = CATEGORIES.map((c) => ({ ...c }));

export const CATEGORY_MAP: Record<RiddleCategory, CategoryMeta> =
  CATEGORY_LIST.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<RiddleCategory, CategoryMeta>
  );

export const RIDDLES: Riddle[] = GENERATED_RIDDLES.map((r) => ({
  ...r,
  options: [...r.options],
}));

/**
 * الأسئلة دائماً بالعربي أياً كانت لغة الواجهة — قاعدة ميكي الثابتة في
 * ألعابه: التبديل EN/AR يترجم الواجهة فقط، ونص السؤال والاختيارات
 * والشرح يفضل عربي.
 */
export function riddleText(
  riddle: Riddle,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  lang: Lang
): { question: string; options: string[]; explanation: string } {
  return {
    question: riddle.question,
    options: riddle.options,
    explanation: riddle.explanation,
  };
}

export function categoryText(
  meta: CategoryMeta,
  lang: Lang
): { label: string; shortLabel: string; description: string } {
  return lang === "en"
    ? {
        label: meta.labelEn,
        shortLabel: meta.shortLabelEn,
        description: meta.descriptionEn,
      }
    : {
        label: meta.label,
        shortLabel: meta.shortLabel,
        description: meta.description,
      };
}
